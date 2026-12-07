import 'server-only';
import { sql, type Tx } from '@/lib/db';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors';
import { auditBy } from '@/lib/server/audit';
import { createVoucher } from '@/lib/server/ledger';
import { fromSigned } from '@/lib/ledger-lines';
import { parseAmount } from '@/lib/money';
import { addDays, today } from '@/lib/format';
import { date, int, optInt, str } from './input';
import type { Actor } from './actor';
import { ACCOUNTS, LATE_DAYS, feedLines, liveryLines, monthClose, paidLines, recognizeLines, share, termLines, termMonths } from '@/lib/riding';

const NAMES: Record<number, string> = { [ACCOUNTS.lessons]: 'Ridlektioner, 6 % moms', [ACCOUNTS.livery]: 'Inackordering, 25 % moms', [ACCOUNTS.extras]: 'Vidarefakturerade tillägg stall, 25 % moms',
  [ACCOUNTS.deferred]: 'Förutbetalda terminsavgifter', [ACCOUNTS.feed]: 'Foder och strö', [ACCOUNTS.vat6]: 'Utgående moms 6 %', [ACCOUNTS.vat25]: 'Utgående moms 25 %', [ACCOUNTS.inVat]: 'Ingående moms', [ACCOUNTS.receivable]: 'Kundfordringar' };
const ensure = async (tx: Tx, companyId: number, lines: { account: number }[]) => { for (const l of lines) if (NAMES[l.account]) await tx`INSERT INTO accounts (company_id, number, name) VALUES (${companyId}, ${l.account}, ${NAMES[l.account]}) ON CONFLICT DO NOTHING`; };
const bankOf = (input: Record<string, unknown>) => { const b = int(input, 'bank_account', 'Bankkonto'); if (b < 1900 || b > 1999) throw new ValidationError('Välj ett bankkonto (19xx)'); return b; };
const amt = (input: Record<string, unknown>, k: string, label: string, required = true) => { const s = str(input, k); if (!s) { if (required) throw new ValidationError(`Ange ${label}`); return 0; } const a = parseAmount(s); if (a == null || a < 0 || (required && a === 0)) throw new ValidationError(`Ogiltigt belopp: ${label}`); return a; };
const past = (input: Record<string, unknown>, k: string, label: string) => { const d = date(input, k, label); if (d > today()) throw new ValidationError('Datum framåt i tiden'); return d; };
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

type Term = { id: number; name: string; starts: string; ends: string };
type Enr = { id: number; term_id: number; rider: string; gross: number; net: number; invoiced_on: string; paid_on: string | null };
const EN = sql`id, term_id, rider, gross::float8 AS gross, net::float8 AS net, to_char(invoiced_on,'YYYY-MM-DD') AS invoiced_on, to_char(paid_on,'YYYY-MM-DD') AS paid_on`;
type Horse = { id: number; name: string; owner: string; fee: number; starts: string; ends: string | null; left_on: string | null };
const HO = sql`id, name, owner, fee::float8 AS fee, to_char(starts,'YYYY-MM-DD') AS starts, to_char(ends,'YYYY-MM-DD') AS ends, to_char(left_on,'YYYY-MM-DD') AS left_on`;
type Liv = { id: number; horse_id: number; month: string; gross: number; invoiced_on: string; paid_on: string | null };
const LV = sql`id, horse_id, month, gross::float8 AS gross, to_char(invoiced_on,'YYYY-MM-DD') AS invoiced_on, to_char(paid_on,'YYYY-MM-DD') AS paid_on`;

async function termState(db: Tx | typeof sql, term: Term) {
  const [r] = await db<{ net: number; done: number }[]>`SELECT (SELECT coalesce(sum(net),0)::float8 FROM ride_enrollments WHERE term_id = ${term.id}) AS net,
    (SELECT coalesce(sum(amount),0)::float8 FROM ride_recognitions WHERE term_id = ${term.id}) AS done`;
  const doneMonths = (await db<{ month: string }[]>`SELECT month FROM ride_recognitions WHERE term_id = ${term.id}`).map((x) => x.month);
  const left = termMonths(term.starts, term.ends).filter((m) => !doneMonths.includes(m));
  const next = left[0] ?? null;
  return { net: r.net, done: r.done, remaining: r.net - r.done, next, close: next ? monthClose(next, term.ends) : null, amount: next ? share(r.net - r.done, left.length) : 0 };
}

export async function overview(companyId: number) {
  const t = today(), late = addDays(t, -LATE_DAYS);
  const [terms, enr, horses, livs, extras, feed] = await Promise.all([
    sql<Term[]>`SELECT id, name, to_char(starts,'YYYY-MM-DD') AS starts, to_char(ends,'YYYY-MM-DD') AS ends FROM ride_terms WHERE company_id = ${companyId} ORDER BY starts DESC LIMIT 6`,
    sql<Enr[]>`SELECT ${EN} FROM ride_enrollments WHERE company_id = ${companyId} AND term_id IN (SELECT id FROM ride_terms WHERE company_id = ${companyId} ORDER BY starts DESC LIMIT 6) ORDER BY rider`,
    sql<Horse[]>`SELECT ${HO} FROM ride_horses WHERE company_id = ${companyId} AND (left_on IS NULL OR left_on >= ${addDays(t, -90)}) ORDER BY (left_on IS NULL) DESC, name`,
    sql<Liv[]>`SELECT ${LV} FROM ride_livery_invoices WHERE company_id = ${companyId} AND (paid_on IS NULL OR invoiced_on >= ${addDays(t, -120)}) ORDER BY month DESC, id DESC`,
    sql<{ id: number; horse_id: number; day: string; description: string; gross: number }[]>`SELECT id, horse_id, to_char(day,'YYYY-MM-DD') AS day, description, gross::float8 AS gross FROM ride_extras WHERE company_id = ${companyId} AND invoice_id IS NULL ORDER BY day`,
    sql<{ id: number; horse: string | null; day: string; description: string; gross: number }[]>`SELECT f.id, h.name AS horse, to_char(f.day,'YYYY-MM-DD') AS day, f.description, f.gross::float8 AS gross FROM ride_feed f LEFT JOIN ride_horses h ON h.id = f.horse_id
      WHERE f.company_id = ${companyId} ORDER BY f.day DESC, f.id DESC LIMIT 20`,
  ]);
  const states = await Promise.all(terms.map((tm) => termState(sql, tm)));
  return {
    terms: terms.map((tm, i) => ({ ...tm, ...states[i], due: !!states[i].close && states[i].close! <= t && states[i].remaining > 0, riders: enr.filter((e) => e.term_id === tm.id).map((e) => ({ ...e, late: !e.paid_on && e.invoiced_on < late })) })),
    horses: horses.map((h) => ({ ...h, overstay: !h.left_on && !!h.ends && h.ends < t, extras: extras.filter((x) => x.horse_id === h.id), invoices: livs.filter((l) => l.horse_id === h.id).map((l) => ({ ...l, late: !l.paid_on && l.invoiced_on < late })) })),
    feed, month: t.slice(0, 7),
  };
}

export async function createTerm(actor: Actor, input: Record<string, unknown>) {
  const name = str(input, 'name', { required: true, label: 'Termin', max: 100 }); const starts = date(input, 'starts', 'Start'); const ends = date(input, 'ends', 'Slut');
  if (ends < starts) throw new ValidationError('Terminen slutar före start');
  if (termMonths(starts, ends).length > 12) throw new ValidationError('En termin kan vara högst tolv månader');
  const ins = await sql<{ id: number }[]>`INSERT INTO ride_terms (company_id, name, starts, ends) VALUES (${actor.companyId}, ${name}, ${starts}, ${ends}) ON CONFLICT (company_id, name) DO NOTHING RETURNING id`;
  if (!ins.length) throw new ConflictError('Terminen finns redan');
  await auditBy(sql, actor, 'create', 'ride_term', ins[0].id, { starts, ends });
  return name;
}

export async function enroll(actor: Actor, termId: number, input: Record<string, unknown>) {
  const rider = str(input, 'rider', { required: true, label: 'Ryttare', max: 200 }); const gross = amt(input, 'gross', 'terminsavgiften inklusive moms'); const d = past(input, 'invoiced_on', 'Fakturadatum');
  return sql.begin(async (tx) => {
    await tx`SELECT pg_advisory_xact_lock(hashtext(${'ride_term:' + actor.companyId + ':' + termId}))`;
    const [tm] = await tx<Term[]>`SELECT id, name, to_char(starts,'YYYY-MM-DD') AS starts, to_char(ends,'YYYY-MM-DD') AS ends FROM ride_terms WHERE id = ${termId} AND company_id = ${actor.companyId}`;
    if (!tm) throw new NotFoundError('Terminen');
    const [{ n }] = await tx<{ n: number }[]>`SELECT count(*)::int AS n FROM ride_recognitions WHERE term_id = ${termId}`;
    if (n >= termMonths(tm.starts, tm.ends).length) throw new ValidationError('Terminen är redan helt intäktsförd');
    const r = termLines(gross);
    const ins = await tx<{ id: number }[]>`INSERT INTO ride_enrollments (company_id, term_id, rider, gross, net, vat, invoiced_on) VALUES (${actor.companyId}, ${termId}, ${rider}, ${gross}, ${r.net}, ${r.vat}, ${d})
      ON CONFLICT (term_id, rider) DO NOTHING RETURNING id`;
    if (!ins.length) throw new ConflictError('Ryttaren är redan anmäld till terminen');
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `Terminsavgift ${tm.name}: ${rider}`, lines: fromSigned(r.lines), sourceType: 'ride_term_fee', sourceId: ins[0].id });
    await tx`UPDATE ride_enrollments SET voucher_id = ${v.id} WHERE id = ${ins[0].id}`;
    await auditBy(tx, actor, 'create', 'ride_enrollment', ins[0].id, { gross });
    return r.vat;
  });
}

export async function enrollmentPaid(actor: Actor, id: number, input: Record<string, unknown>) {
  const d = past(input, 'date', 'Datum'); const bank = bankOf(input);
  return sql.begin(async (tx) => {
    const [e] = await tx<Enr[]>`SELECT ${EN} FROM ride_enrollments WHERE id = ${id} AND company_id = ${actor.companyId} FOR UPDATE`;
    if (!e) throw new NotFoundError('Terminsavgiften');
    if (e.paid_on) throw new ConflictError('Terminsavgiften är redan betald');
    if (d < e.invoiced_on) throw new ValidationError('Datum före fakturadatum');
    const lines = paidLines(e.gross, bank);
    await ensure(tx, actor.companyId, lines);
    await createVoucher(tx, { actor, date: d, description: `Betald terminsavgift: ${e.rider}`, lines: fromSigned(lines), sourceType: 'ride_term_paid', sourceId: id });
    await tx`UPDATE ride_enrollments SET paid_on = ${d} WHERE id = ${id}`;
    await auditBy(tx, actor, 'paid', 'ride_enrollment', id, {});
    return e.gross;
  });
}

export async function recognizeTerm(actor: Actor, termId: number) {
  return sql.begin(async (tx) => {
    await tx`SELECT pg_advisory_xact_lock(hashtext(${'ride_term:' + actor.companyId + ':' + termId}))`;
    const [tm] = await tx<Term[]>`SELECT id, name, to_char(starts,'YYYY-MM-DD') AS starts, to_char(ends,'YYYY-MM-DD') AS ends FROM ride_terms WHERE id = ${termId} AND company_id = ${actor.companyId}`;
    if (!tm) throw new NotFoundError('Terminen');
    const s = await termState(tx, tm);
    if (!s.next || !s.close) throw new ConflictError('Terminen är redan helt intäktsförd');
    if (s.close > today()) throw new ValidationError(`Månaden är inte slut förrän ${s.close}`);
    if (s.remaining <= 0) throw new ValidationError('Det finns inga terminsavgifter att intäktsföra');
    const ins = await tx<{ id: number }[]>`INSERT INTO ride_recognitions (company_id, term_id, month, amount) VALUES (${actor.companyId}, ${termId}, ${s.next}, ${s.amount}) ON CONFLICT (term_id, month) DO NOTHING RETURNING id`;
    if (!ins.length) throw new ConflictError('Månaden är redan intäktsförd');
    const [{ last }] = await tx<{ last: string | null }[]>`SELECT to_char(max(invoiced_on),'YYYY-MM-DD') AS last FROM ride_enrollments WHERE term_id = ${termId}`;
    const vdate = last && last > s.close ? last : s.close;
    const lines = recognizeLines(s.amount);
    await ensure(tx, actor.companyId, lines);
    const v = await createVoucher(tx, { actor, date: vdate, description: `Terminsavgifter ${tm.name}, ${s.next}`, lines: fromSigned(lines), sourceType: 'ride_term_recognize', sourceId: ins[0].id });
    await tx`UPDATE ride_recognitions SET voucher_id = ${v.id} WHERE id = ${ins[0].id}`;
    await auditBy(tx, actor, 'recognize', 'ride_term', termId, { month: s.next, amount: s.amount });
    return s.amount;
  });
}

export async function addHorse(actor: Actor, input: Record<string, unknown>) {
  const name = str(input, 'name', { required: true, label: 'Häst', max: 100 }); const owner = str(input, 'owner', { required: true, label: 'Ägare', max: 200 });
  const fee = amt(input, 'fee', 'månadsavgiften inklusive moms'); const starts = date(input, 'starts', 'Avtalet börjar'); const ends = date(input, 'ends', 'Avtalet slutar', false) || null;
  if (ends && ends < starts) throw new ValidationError('Avtalet slutar före start');
  const ins = await sql<{ id: number }[]>`INSERT INTO ride_horses (company_id, name, owner, fee, starts, ends) VALUES (${actor.companyId}, ${name}, ${owner}, ${fee}, ${starts}, ${ends}) ON CONFLICT (company_id, name) DO NOTHING RETURNING id`;
  if (!ins.length) throw new ConflictError('Det finns redan en häst med det namnet');
  await auditBy(sql, actor, 'create', 'ride_horse', ins[0].id, { fee });
  return name;
}

export async function addExtra(actor: Actor, horseId: number, input: Record<string, unknown>) {
  const description = str(input, 'description', { required: true, label: 'Beskrivning', max: 200 }); const gross = amt(input, 'gross', 'beloppet inklusive moms'); const d = past(input, 'day', 'Datum');
  return sql.begin(async (tx) => {
    const [h] = await tx<Horse[]>`SELECT ${HO} FROM ride_horses WHERE id = ${horseId} AND company_id = ${actor.companyId} FOR UPDATE`;
    if (!h) throw new NotFoundError('Hästen');
    if (h.left_on) throw new ConflictError('Hästen har lämnat stallet');
    if (d < h.starts) throw new ValidationError('Datum före avtalets start');
    const [inv] = await tx<{ n: number }[]>`SELECT count(*)::int AS n FROM ride_livery_invoices WHERE horse_id = ${horseId} AND month >= ${d.slice(0, 7)}`;
    if (inv.n) throw new ConflictError('Månaden är redan fakturerad för hästen – välj ett senare datum');
    await tx`INSERT INTO ride_extras (company_id, horse_id, day, description, gross) VALUES (${actor.companyId}, ${horseId}, ${d}, ${description}, ${gross})`;
    await auditBy(tx, actor, 'extra', 'ride_horse', horseId, { gross });
    return gross;
  });
}

/** Fakturera inackordering för en månad med månadens tillägg */
export async function invoiceLivery(actor: Actor, horseId: number, input: Record<string, unknown>) {
  const month = str(input, 'month', { required: true, label: 'Månad' });
  if (!MONTH.test(month)) throw new ValidationError('Månad måste anges som ÅÅÅÅ-MM');
  const d = past(input, 'invoiced_on', 'Fakturadatum');
  if (month > today().slice(0, 7)) throw new ValidationError('Inackordering faktureras för innevarande eller tidigare månader');
  return sql.begin(async (tx) => {
    const [h] = await tx<Horse[]>`SELECT ${HO} FROM ride_horses WHERE id = ${horseId} AND company_id = ${actor.companyId} FOR UPDATE`;
    if (!h) throw new NotFoundError('Hästen');
    if (h.left_on && h.left_on < month + '-01') throw new ValidationError('Hästen hade lämnat stallet före den månaden');
    const end = monthClose(month, '9999-12-31');
    if (h.starts > end || (h.ends && h.ends < month + '-01')) throw new ValidationError('Hästen hade inget avtal den månaden');
    const extras = await tx<{ id: number; gross: number }[]>`SELECT id, gross::float8 AS gross FROM ride_extras WHERE horse_id = ${horseId} AND invoice_id IS NULL AND day <= ${end}`;
    const ex = extras.reduce((s, x) => s + x.gross, 0);
    const r = liveryLines(h.fee, ex);
    const ins = await tx<{ id: number }[]>`INSERT INTO ride_livery_invoices (company_id, horse_id, month, gross, vat, invoiced_on) VALUES (${actor.companyId}, ${horseId}, ${month}, ${r.gross}, ${r.vat}, ${d})
      ON CONFLICT (horse_id, month) DO NOTHING RETURNING id`;
    if (!ins.length) throw new ConflictError('Månaden är redan fakturerad för hästen');
    if (extras.length) await tx`UPDATE ride_extras SET invoice_id = ${ins[0].id} WHERE id IN ${tx(extras.map((x) => x.id))}`;
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `Inackordering ${month}: ${h.name}`, lines: fromSigned(r.lines), sourceType: 'ride_livery', sourceId: ins[0].id });
    await tx`UPDATE ride_livery_invoices SET voucher_id = ${v.id} WHERE id = ${ins[0].id}`;
    await auditBy(tx, actor, 'invoice', 'ride_livery', ins[0].id, { month, gross: r.gross });
    return r.gross;
  });
}

export async function liveryPaid(actor: Actor, id: number, input: Record<string, unknown>) {
  const d = past(input, 'date', 'Datum'); const bank = bankOf(input);
  return sql.begin(async (tx) => {
    const [l] = await tx<Liv[]>`SELECT ${LV} FROM ride_livery_invoices WHERE id = ${id} AND company_id = ${actor.companyId} FOR UPDATE`;
    if (!l) throw new NotFoundError('Fakturan');
    if (l.paid_on) throw new ConflictError('Fakturan är redan betald');
    if (d < l.invoiced_on) throw new ValidationError('Datum före fakturadatum');
    const lines = paidLines(l.gross, bank);
    await ensure(tx, actor.companyId, lines);
    await createVoucher(tx, { actor, date: d, description: `Betald inackordering ${l.month}`, lines: fromSigned(lines), sourceType: 'ride_livery_paid', sourceId: id });
    await tx`UPDATE ride_livery_invoices SET paid_on = ${d} WHERE id = ${id}`;
    await auditBy(tx, actor, 'paid', 'ride_livery', id, {});
    return l.gross;
  });
}

export async function checkout(actor: Actor, horseId: number) {
  const [h] = await sql<{ id: number }[]>`UPDATE ride_horses SET left_on = ${today()} WHERE id = ${horseId} AND company_id = ${actor.companyId} AND left_on IS NULL RETURNING id`;
  if (!h) throw new ConflictError('Hästen har redan lämnat stallet');
  await auditBy(sql, actor, 'checkout', 'ride_horse', horseId, {});
}

export async function bookFeed(actor: Actor, input: Record<string, unknown>) {
  const description = str(input, 'description', { required: true, label: 'Beskrivning', max: 200 }); const gross = amt(input, 'gross', 'beloppet inklusive moms');
  const rate = int(input, 'vat_rate', 'Momssats'); if (![25, 12, 0].includes(rate)) throw new ValidationError('Ogiltig momssats');
  const d = past(input, 'day', 'Datum'); const bank = bankOf(input); const horseId = optInt(input, 'horse_id', 'Häst');
  return sql.begin(async (tx) => {
    if (horseId) { const [h] = await tx`SELECT 1 FROM ride_horses WHERE id = ${horseId} AND company_id = ${actor.companyId}`; if (!h) throw new NotFoundError('Hästen'); }
    const r = feedLines(gross, rate, bank);
    const ins = await tx<{ id: number }[]>`INSERT INTO ride_feed (company_id, horse_id, day, description, gross, vat) VALUES (${actor.companyId}, ${horseId}, ${d}, ${description}, ${gross}, ${r.vat}) RETURNING id`;
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `Foder och strö: ${description}`, lines: fromSigned(r.lines), sourceType: 'ride_feed', sourceId: ins[0].id });
    await tx`UPDATE ride_feed SET voucher_id = ${v.id} WHERE id = ${ins[0].id}`;
    await auditBy(tx, actor, 'create', 'ride_feed', ins[0].id, { gross });
    return gross - r.vat;
  });
}

/** Att göra: obetald inackordering över 30 dagar och hästar kvar efter avtalets slut */
export async function todoCount(companyId: number) {
  const t = today();
  const [r] = await sql<{ n: number }[]>`SELECT
    (SELECT count(*)::int FROM ride_livery_invoices WHERE company_id = ${companyId} AND paid_on IS NULL AND invoiced_on < ${addDays(t, -LATE_DAYS)}) +
    (SELECT count(*)::int FROM ride_horses WHERE company_id = ${companyId} AND left_on IS NULL AND ends < ${t}) AS n`;
  return r.n;
}
