import 'server-only';
import { sql, type Tx } from '@/lib/db';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors';
import { auditBy } from '@/lib/server/audit';
import { createVoucher } from '@/lib/server/ledger';
import { fromSigned } from '@/lib/ledger-lines';
import { parseAmount } from '@/lib/money';
import { addDays, today } from '@/lib/format';
import type { Actor } from './actor';
import { date, int, str } from './input';
import { monthEndOf, share } from '@/lib/garden';
import { ACCOUNTS, feeOf, paymentLines, recognitionLines, termMonths, ticketLines } from '@/lib/arts-school';

const NAMES: Record<number, string> = { [ACCOUNTS.course]: 'Kursavgifter, 25 % moms', [ACCOUNTS.tickets]: 'Biljetter uppvisningar och konserter, 6 % moms', [ACCOUNTS.prepaid]: 'Förutbetalda kursavgifter',
  [ACCOUNTS.vat25]: 'Utgående moms 25 %', [ACCOUNTS.vat6]: 'Utgående moms 6 %' };
const ensure = async (tx: Tx, companyId: number, lines: { account: number }[]) => { for (const l of lines) if (NAMES[l.account]) await tx`INSERT INTO accounts (company_id, number, name) VALUES (${companyId}, ${l.account}, ${NAMES[l.account]}) ON CONFLICT DO NOTHING`; };
const bankOf = (input: Record<string, unknown>) => { const b = int(input, 'bank_account', 'Bankkonto'); if (b < 1900 || b > 1999) throw new ValidationError('Välj ett bankkonto (19xx)'); return b; };
const amt = (input: Record<string, unknown>, k: string, label: string, required = true) => { const s = str(input, k); if (!s) { if (required) throw new ValidationError(`Ange ${label}`); return 0; } const a = parseAmount(s); if (a == null || a < 0 || (required && a === 0)) throw new ValidationError(`Ogiltigt belopp: ${label}`); return a; };
const past = (input: Record<string, unknown>, k: string, label: string) => { const d = date(input, k, label); if (d > today()) throw new ValidationError('Datum framåt i tiden'); return d; };

type Term = { id: number; name: string; starts_on: string; ends_on: string };
const T = sql`id, name, to_char(starts_on,'YYYY-MM-DD') AS starts_on, to_char(ends_on,'YYYY-MM-DD') AS ends_on`;

export async function overview(companyId: number) {
  const t = today(), month = t.slice(0, 7);
  const [terms, enr, recs, tickets] = await Promise.all([
    sql<Term[]>`SELECT ${T} FROM as_terms WHERE company_id = ${companyId} AND ends_on >= ${addDays(t, -400)} ORDER BY starts_on DESC LIMIT 20`,
    sql<{ id: number; term_id: number; student: string; course: string; fee: number; sibling: boolean; paid_on: string | null; net: number | null }[]>`SELECT e.id, e.term_id, e.student, e.course, e.fee::float8 AS fee, e.sibling,
      to_char(e.paid_on,'YYYY-MM-DD') AS paid_on, e.net::float8 AS net FROM as_enrollments e JOIN as_terms t ON t.id = e.term_id WHERE e.company_id = ${companyId} AND t.ends_on >= ${addDays(t, -400)} ORDER BY e.student, e.course`,
    sql<{ term_id: number; month: string; amount: number }[]>`SELECT term_id, month, amount::float8 AS amount FROM as_recognitions WHERE company_id = ${companyId}`,
    sql<{ id: number; event: string; day: string; gross: number }[]>`SELECT id, event, to_char(day,'YYYY-MM-DD') AS day, gross::float8 AS gross FROM as_tickets WHERE company_id = ${companyId} ORDER BY day DESC, id DESC LIMIT 20`,
  ]);
  return { tickets, terms: terms.map((tm) => {
    const months = termMonths(tm.starts_on, tm.ends_on), done = new Set(recs.filter((r) => r.term_id === tm.id).map((r) => r.month));
    const paid = enr.filter((e) => e.term_id === tm.id).reduce((s, e) => s + (e.net ?? 0), 0), recognized = recs.filter((r) => r.term_id === tm.id).reduce((s, r) => s + r.amount, 0);
    const next = months.find((m) => !done.has(m));
    return { ...tm, months: months.length, next: next && next <= month ? next : null, deferred: paid - recognized,
      enrollments: enr.filter((e) => e.term_id === tm.id).map((e) => ({ ...e, unpaid: !e.paid_on && tm.starts_on <= t })) };
  }) };
}

export async function addTerm(actor: Actor, input: Record<string, unknown>) {
  const name = str(input, 'name', { required: true, label: 'Termin', max: 100 }); const s = date(input, 'starts_on', 'Start'), e = date(input, 'ends_on', 'Slut');
  if (e <= s) throw new ValidationError('Terminen ska sluta efter att den börjar');
  if (termMonths(s, e).length > 12) throw new ValidationError('En termin kan vara högst tolv månader');
  const r = await sql<{ id: number }[]>`INSERT INTO as_terms (company_id, name, starts_on, ends_on) VALUES (${actor.companyId}, ${name}, ${s}, ${e}) ON CONFLICT (company_id, name) DO NOTHING RETURNING id`;
  if (!r.length) throw new ConflictError('Terminen finns redan');
  await auditBy(sql, actor, 'create', 'as_term', r[0].id, { s, e });
  return name;
}

export async function enroll(actor: Actor, id: number, input: Record<string, unknown>) {
  const student = str(input, 'student', { required: true, label: 'Elev', max: 200 }); const course = str(input, 'course', { required: true, label: 'Kurs', max: 200 });
  const sibling = str(input, 'sibling') === 'on'; const fee = feeOf(amt(input, 'fee', 'terminsavgiften inklusive moms'), sibling);
  const [tm] = await sql<{ id: number }[]>`SELECT id FROM as_terms WHERE id = ${id} AND company_id = ${actor.companyId}`;
  if (!tm) throw new NotFoundError('Terminen');
  const r = await sql<{ id: number }[]>`INSERT INTO as_enrollments (company_id, term_id, student, course, fee, sibling) VALUES (${actor.companyId}, ${id}, ${student}, ${course}, ${fee}, ${sibling}) ON CONFLICT (term_id, student, course) DO NOTHING RETURNING id`;
  if (!r.length) throw new ConflictError(`${student} är redan anmäld till ${course}`);
  await auditBy(sql, actor, 'enroll', 'as_term', id, { fee, sibling });
  return { student, fee, sibling };
}

/** Betald terminsavgift: förutbetald intäkt, eller direkt intäkt om terminen redan är helt intäktsförd */
export async function pay(actor: Actor, id: number, input: Record<string, unknown>) {
  const d = past(input, 'date', 'Betaldatum'); const bank = bankOf(input);
  return sql.begin(async (tx) => {
    const [e] = await tx<{ term_id: number; student: string; course: string; fee: number; paid_on: string | null }[]>`SELECT term_id, student, course, fee::float8 AS fee, to_char(paid_on,'YYYY-MM-DD') AS paid_on
      FROM as_enrollments WHERE id = ${id} AND company_id = ${actor.companyId} FOR UPDATE`;
    if (!e) throw new NotFoundError('Anmälan');
    if (e.paid_on) throw new ConflictError('Avgiften är redan betald');
    await tx`SELECT pg_advisory_xact_lock(hashtext(${'as_term:' + actor.companyId + ':' + e.term_id}))`;
    const [tm] = await tx<Term[]>`SELECT ${T} FROM as_terms WHERE id = ${e.term_id}`;
    const [{ n }] = await tx<{ n: number }[]>`SELECT count(*)::int AS n FROM as_recognitions WHERE term_id = ${e.term_id}`;
    const r = paymentLines(e.fee, bank);
    const direct = n >= termMonths(tm.starts_on, tm.ends_on).length;
    const lines = direct ? r.lines.map((l) => (l.account === ACCOUNTS.prepaid ? { ...l, account: ACCOUNTS.course } : l)) : r.lines;
    await ensure(tx, actor.companyId, lines);
    const v = await createVoucher(tx, { actor, date: d, description: `Terminsavgift ${tm.name}: ${e.student} (${e.course})`, lines: fromSigned(lines), sourceType: 'arts_payment', sourceId: id });
    await tx`UPDATE as_enrollments SET paid_on = ${d}, net = ${direct ? 0 : r.net}, voucher_id = ${v.id} WHERE id = ${id}`;
    await auditBy(tx, actor, 'pay', 'as_enrollment', id, { gross: e.fee, direct });
    return { net: r.net, vat: r.vat, direct };
  });
}

/** Intäktsför nästa månad av terminen: kvarvarande förutbetalt fördelat på återstående månader */
export async function recognize(actor: Actor, id: number) {
  const t = today();
  return sql.begin(async (tx) => {
    const [tm] = await tx<Term[]>`SELECT ${T} FROM as_terms WHERE id = ${id} AND company_id = ${actor.companyId}`;
    if (!tm) throw new NotFoundError('Terminen');
    await tx`SELECT pg_advisory_xact_lock(hashtext(${'as_term:' + actor.companyId + ':' + id}))`;
    const months = termMonths(tm.starts_on, tm.ends_on);
    const done = new Set((await tx<{ month: string }[]>`SELECT month FROM as_recognitions WHERE term_id = ${id}`).map((r) => r.month));
    const next = months.find((m) => !done.has(m));
    if (!next) throw new ConflictError('Terminen är helt intäktsförd');
    if (next > t.slice(0, 7)) throw new ValidationError(`${next} har inte börjat`);
    const [s] = await tx<{ paid: number; rec: number; last: string | null }[]>`SELECT (SELECT coalesce(sum(net),0)::float8 FROM as_enrollments WHERE term_id = ${id}) AS paid,
      (SELECT coalesce(sum(amount),0)::float8 FROM as_recognitions WHERE term_id = ${id}) AS rec, (SELECT to_char(max(paid_on),'YYYY-MM-DD') FROM as_enrollments WHERE term_id = ${id}) AS last`;
    if (s.paid - s.rec <= 0) throw new ValidationError('Det finns inga betalda avgifter att intäktsföra – registrera betalningar först');
    const amount = share(s.paid - s.rec, months.length - months.indexOf(next));
    const end = monthEndOf(next) < t ? monthEndOf(next) : t;
    const vdate = s.last && s.last > end ? s.last : end;
    const [ins] = await tx<{ id: number }[]>`INSERT INTO as_recognitions (company_id, term_id, month, amount) VALUES (${actor.companyId}, ${id}, ${next}, ${amount}) ON CONFLICT DO NOTHING RETURNING id`;
    if (!ins) throw new ConflictError('Månaden är redan intäktsförd');
    if (amount > 0) {
      const lines = recognitionLines(amount);
      await ensure(tx, actor.companyId, lines);
      const v = await createVoucher(tx, { actor, date: vdate, description: `Intäktsföring kursavgifter ${tm.name} ${next}`, lines: fromSigned(lines), sourceType: 'arts_recognition', sourceId: ins.id });
      await tx`UPDATE as_recognitions SET voucher_id = ${v.id} WHERE id = ${ins.id}`;
    }
    await auditBy(tx, actor, 'recognize', 'as_term', id, { month: next, amount });
    return { month: next, amount };
  });
}

export async function tickets(actor: Actor, input: Record<string, unknown>) {
  const event = str(input, 'event', { required: true, label: 'Föreställning', max: 200 }); const gross = amt(input, 'gross', 'biljettintäkten inklusive moms');
  const d = past(input, 'day', 'Datum'); const bank = bankOf(input);
  return sql.begin(async (tx) => {
    const r = ticketLines(gross, bank);
    const [ins] = await tx<{ id: number }[]>`INSERT INTO as_tickets (company_id, event, day, gross) VALUES (${actor.companyId}, ${event}, ${d}, ${gross}) RETURNING id`;
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `Biljetter: ${event}`, lines: fromSigned(r.lines), sourceType: 'arts_tickets', sourceId: ins.id });
    await tx`UPDATE as_tickets SET voucher_id = ${v.id} WHERE id = ${ins.id}`;
    await auditBy(tx, actor, 'tickets', 'as_ticket', ins.id, { gross });
    return r.vat;
  });
}

/** Att göra: anmälningar som inte är betalda när terminen har börjat */
export async function todoCount(companyId: number) {
  const [r] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM as_enrollments e JOIN as_terms t ON t.id = e.term_id WHERE e.company_id = ${companyId} AND e.paid_on IS NULL AND t.starts_on <= ${today()}`;
  return r.n;
}
