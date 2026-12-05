import 'server-only';
import { sql, type Tx } from '@/lib/db';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors';
import { auditBy } from '@/lib/server/audit';
import { createVoucher } from '@/lib/server/ledger';
import { fromSigned } from '@/lib/ledger-lines';
import { parseAmount } from '@/lib/money';
import { addDays, today } from '@/lib/format';
import { date, int, str } from './input';
import type { Actor } from './actor';
import { ACCOUNTS, EXPIRY_WARN_DAYS, MAX_PAUSE, addMonths, cancelPlan, dueMonths, membershipSaleLines, ptSaleLines, ptUseLines, recognizeLines, refundLines, slice } from '@/lib/gym';

const NAMES: Record<number, string> = { [ACCOUNTS.membershipAdvance]: 'Förskott gymkort', [ACCOUNTS.ptAdvance]: 'Förskott PT-klippkort', [ACCOUNTS.membershipIncome]: 'Medlemsavgifter gym, 6 % moms', [ACCOUNTS.ptIncome]: 'Personlig träning, 25 % moms', [ACCOUNTS.vat6]: 'Utgående moms 6 %', [ACCOUNTS.vat25]: 'Utgående moms 25 %' };
const ensure = async (tx: Tx, companyId: number, lines: { account: number }[]) => { for (const l of lines) if (NAMES[l.account]) await tx`INSERT INTO accounts (company_id, number, name) VALUES (${companyId}, ${l.account}, ${NAMES[l.account]}) ON CONFLICT DO NOTHING`; };
const bankOf = (input: Record<string, unknown>) => { const b = int(input, 'bank_account', 'Bankkonto'); if (b < 1900 || b > 1999) throw new ValidationError('Välj ett bankkonto (19xx)'); return b; };
const priceOf = (input: Record<string, unknown>) => { const p = parseAmount(str(input, 'price')); if (p == null || p <= 0) throw new ValidationError('Ange priset inklusive moms'); return p; };

type Membership = { id: number; member: string; months: number; start_on: string; next_due: string; end_on: string; price: number; net: number; vat: number; consumed: number; refunded: number; paused_months: number; cancelled_on: string | null };
const M = sql`id, member, months, to_char(start_on,'YYYY-MM-DD') AS start_on, to_char(next_due,'YYYY-MM-DD') AS next_due, to_char(end_on,'YYYY-MM-DD') AS end_on,
  price::float8 AS price, net::float8 AS net, vat::float8 AS vat, consumed, refunded, paused_months, to_char(cancelled_on,'YYYY-MM-DD') AS cancelled_on`;
type Pt = { id: number; member: string; sessions: number; used: number; price: number; net: number; vat: number; sold_on: string };

export async function overview(companyId: number) {
  const [members, pts] = await Promise.all([
    sql<Membership[]>`SELECT ${M} FROM gym_memberships WHERE company_id = ${companyId} ORDER BY cancelled_on NULLS FIRST, end_on, id`,
    sql<Pt[]>`SELECT id, member, sessions, used, price::float8 AS price, net::float8 AS net, vat::float8 AS vat, to_char(sold_on,'YYYY-MM-DD') AS sold_on FROM gym_pt_cards WHERE company_id = ${companyId} ORDER BY (used < sessions) DESC, sold_on DESC, id DESC`,
  ]);
  const t = today(), warn = addDays(t, EXPIRY_WARN_DAYS);
  const rows = members.map((m) => {
    const left = m.months - m.consumed - m.refunded;
    const active = !m.cancelled_on && left > 0;
    return { ...m, left, active, due: active ? dueMonths(m.next_due, t, left) : 0, expiring: active && m.end_on <= warn && m.end_on >= t };
  });
  return {
    members: rows, pts,
    deferred: rows.reduce((s, m) => s + m.net - slice(m.net, m.months, 0, m.consumed + m.refunded), 0),
    ptDeferred: pts.reduce((s, p) => s + p.net - slice(p.net, p.sessions, 0, p.used), 0),
  };
}

export async function sellMembership(actor: Actor, input: Record<string, unknown>) {
  const member = str(input, 'member', { required: true, label: 'Medlem', max: 200 });
  const months = int(input, 'months', 'Antal månader');
  if (months < 1 || months > 36) throw new ValidationError('Kortet kan gälla 1–36 månader');
  const start = date(input, 'start_on', 'Startdatum');
  const price = priceOf(input), bank = bankOf(input);
  return sql.begin(async (tx) => {
    const r = membershipSaleLines(price, bank);
    const [m] = await tx<{ id: number }[]>`INSERT INTO gym_memberships (company_id, member, months, start_on, next_due, end_on, price, net, vat)
      VALUES (${actor.companyId}, ${member}, ${months}, ${start}, ${addMonths(start, 1)}, ${addMonths(start, months)}, ${price}, ${r.net}, ${r.vat}) RETURNING id`;
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: start <= today() ? start : today(), description: `Gymkort ${months} mån: ${member}`, lines: fromSigned(r.lines), sourceType: 'gym_membership', sourceId: m.id });
    await tx`UPDATE gym_memberships SET voucher_id = ${v.id} WHERE id = ${m.id}`;
    await auditBy(tx, actor, 'create', 'gym_membership', m.id, { months, price });
    return r.vat;
  });
}

const lock = async (tx: Tx, actor: Actor, id: number) => {
  const [m] = await tx<Membership[]>`SELECT ${M} FROM gym_memberships WHERE id = ${id} AND company_id = ${actor.companyId} FOR UPDATE`;
  if (!m) throw new NotFoundError('Medlemskortet');
  return m;
};

/** Intäktsför avslutade månader */
export async function recognize(actor: Actor, id: number, input: Record<string, unknown>) {
  const d = date(input, 'date', 'Datum');
  if (d > today()) throw new ValidationError('Månader kan inte intäktsföras i förväg');
  return sql.begin(async (tx) => {
    const m = await lock(tx, actor, id);
    if (m.cancelled_on) throw new ConflictError('Kortet är uppsagt');
    const k = dueMonths(m.next_due, d, m.months - m.consumed - m.refunded);
    if (!k) throw new ValidationError('Ingen ny avslutad månad att intäktsföra');
    const amount = slice(m.net, m.months, m.consumed, k);
    const lines = recognizeLines(amount);
    await ensure(tx, actor.companyId, lines);
    await createVoucher(tx, { actor, date: d, description: `Gymkort ${m.member}: ${k} mån intäktsförd`, lines: fromSigned(lines), sourceType: 'gym_recognize', sourceId: id });
    await tx`UPDATE gym_memberships SET consumed = consumed + ${k}, next_due = ${addMonths(m.next_due, k)} WHERE id = ${id}`;
    await auditBy(tx, actor, 'recognize', 'gym_membership', id, { months: k, amount });
    return amount;
  });
}

/** Uppehåll: resterande månader skjuts fram */
export async function pause(actor: Actor, id: number, input: Record<string, unknown>) {
  const n = int(input, 'months', 'Antal månader');
  if (n < 1 || n > 3) throw new ValidationError('Uppehåll kan vara 1–3 månader åt gången');
  return sql.begin(async (tx) => {
    const m = await lock(tx, actor, id);
    if (m.cancelled_on || m.consumed + m.refunded >= m.months) throw new ConflictError('Kortet är inte aktivt');
    if (dueMonths(m.next_due, today(), m.months - m.consumed - m.refunded)) throw new ValidationError('Intäktsför avslutade månader först');
    if (m.paused_months + n > MAX_PAUSE) throw new ValidationError(`Högst ${MAX_PAUSE} månaders uppehåll per kort`);
    await tx`UPDATE gym_memberships SET paused_months = paused_months + ${n}, next_due = ${addMonths(m.next_due, n)}, end_on = ${addMonths(m.end_on, n)} WHERE id = ${id}`;
    await auditBy(tx, actor, 'pause', 'gym_membership', id, { months: n });
    return addMonths(m.end_on, n);
  });
}

/** Uppsägning: pågående månad intäktsförs, resten betalas tillbaka med moms */
export async function cancel(actor: Actor, id: number, input: Record<string, unknown>) {
  const d = date(input, 'date', 'Datum'); const bank = bankOf(input);
  if (d > today()) throw new ValidationError('Datum framåt i tiden');
  return sql.begin(async (tx) => {
    const m = await lock(tx, actor, id);
    if (m.cancelled_on) throw new ConflictError('Kortet är redan uppsagt');
    const left = m.months - m.consumed - m.refunded;
    if (left <= 0) throw new ConflictError('Kortet är redan förbrukat');
    if (dueMonths(m.next_due, d, left) || dueMonths(m.next_due, today(), left)) throw new ValidationError('Intäktsför avslutade månader först');
    const [last] = await tx<{ d: string | null }[]>`SELECT to_char(max(date),'YYYY-MM-DD') AS d FROM vouchers WHERE company_id = ${actor.companyId} AND source_type = 'gym_recognize' AND source_id = ${id}`;
    if (last?.d && d < last.d) throw new ValidationError('Datum före senast intäktsförda månad');
    const p = cancelPlan({ net: m.net, vat: m.vat, months: m.months, consumed: m.consumed, started: m.consumed > 0 || d >= m.start_on });
    if (p.recognize) {
      const lines = recognizeLines(p.recognize);
      await ensure(tx, actor.companyId, lines);
      await createVoucher(tx, { actor, date: d, description: `Gymkort ${m.member}: pågående månad vid uppsägning`, lines: fromSigned(lines), sourceType: 'gym_recognize', sourceId: id });
    }
    if (p.refund) {
      const lines = refundLines(p.refundNet, p.refundVat, bank);
      await ensure(tx, actor.companyId, lines);
      await createVoucher(tx, { actor, date: d, description: `Gymkort ${m.member}: återbetalning ${p.refundMonths} mån`, lines: fromSigned(lines), sourceType: 'gym_refund', sourceId: id });
    }
    await tx`UPDATE gym_memberships SET consumed = consumed + ${p.keep}, refunded = refunded + ${p.refundMonths}, cancelled_on = ${d} WHERE id = ${id}`;
    await auditBy(tx, actor, 'cancel', 'gym_membership', id, { refund: p.refund });
    return p.refund;
  });
}

export async function sellPt(actor: Actor, input: Record<string, unknown>) {
  const member = str(input, 'member', { required: true, label: 'Kund', max: 200 });
  const sessions = int(input, 'sessions', 'Antal pass');
  if (sessions < 1 || sessions > 100) throw new ValidationError('Kortet kan ha 1–100 pass');
  const price = priceOf(input), bank = bankOf(input), d = date(input, 'date', 'Datum');
  if (d > today()) throw new ValidationError('Försäljningen kan inte ligga i framtiden');
  return sql.begin(async (tx) => {
    const r = ptSaleLines(price, bank);
    const [p] = await tx<{ id: number }[]>`INSERT INTO gym_pt_cards (company_id, member, sessions, price, net, vat, sold_on) VALUES (${actor.companyId}, ${member}, ${sessions}, ${price}, ${r.net}, ${r.vat}, ${d}) RETURNING id`;
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `PT-klippkort ${sessions} pass: ${member}`, lines: fromSigned(r.lines), sourceType: 'gym_pt', sourceId: p.id });
    await tx`UPDATE gym_pt_cards SET voucher_id = ${v.id} WHERE id = ${p.id}`;
    await auditBy(tx, actor, 'create', 'gym_pt', p.id, { sessions, price });
    return r.vat;
  });
}

export async function usePt(actor: Actor, id: number, input: Record<string, unknown>) {
  const n = int(input, 'count', 'Antal pass'); const d = date(input, 'date', 'Datum');
  if (n < 1) throw new ValidationError('Ange antal pass');
  if (d > today()) throw new ValidationError('Pass kan inte registreras i förväg');
  return sql.begin(async (tx) => {
    const [p] = await tx<Pt[]>`SELECT id, member, sessions, used, price::float8 AS price, net::float8 AS net, vat::float8 AS vat, to_char(sold_on,'YYYY-MM-DD') AS sold_on FROM gym_pt_cards WHERE id = ${id} AND company_id = ${actor.companyId} FOR UPDATE`;
    if (!p) throw new NotFoundError('Klippkortet');
    if (p.used + n > p.sessions) throw new ValidationError(`Bara ${p.sessions - p.used} pass kvar`);
    if (d < p.sold_on) throw new ValidationError('Datum före köpet');
    const amount = slice(p.net, p.sessions, p.used, n);
    const lines = ptUseLines(amount);
    await ensure(tx, actor.companyId, lines);
    await createVoucher(tx, { actor, date: d, description: `PT ${p.member}: ${n} pass`, lines: fromSigned(lines), sourceType: 'gym_pt_use', sourceId: id });
    await tx`UPDATE gym_pt_cards SET used = used + ${n} WHERE id = ${id}`;
    await auditBy(tx, actor, 'use', 'gym_pt', id, { count: n, amount });
    return amount;
  });
}

/** Att göra: aktiva kort som går ut inom 30 dagar */
export async function todoCount(companyId: number) {
  return (await overview(companyId)).members.filter((m) => m.expiring).length;
}
