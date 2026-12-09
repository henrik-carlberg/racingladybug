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
import { ACCOUNTS, advanceLines, deliveryLines, hoursCost, issueLines, parseHours, purchaseLines, wasteLines, workLines } from '@/lib/joinery';

const NAMES: Record<number, string> = { [ACCOUNTS.sales]: 'Försäljning snickeri och möbler, 25 % moms', [ACCOUNTS.wip]: 'Pågående kundorder', [ACCOUNTS.cogs]: 'Kostnad sålda kundorder',
  [ACCOUNTS.stock]: 'Lager virke och beslag', [ACCOUNTS.waste]: 'Svinn virke och beslag', [ACCOUNTS.ownWork]: 'Aktiverat eget arbete i kundorder', [ACCOUNTS.advance]: 'Förskott från kunder, snickeri',
  [ACCOUNTS.receivable]: 'Kundfordringar', [ACCOUNTS.vat25]: 'Utgående moms 25 %', [ACCOUNTS.inVat]: 'Ingående moms' };
const ensure = async (tx: Tx, companyId: number, lines: { account: number }[]) => { for (const l of lines) if (NAMES[l.account]) await tx`INSERT INTO accounts (company_id, number, name) VALUES (${companyId}, ${l.account}, ${NAMES[l.account]}) ON CONFLICT DO NOTHING`; };
const bankOf = (input: Record<string, unknown>) => { const b = int(input, 'bank_account', 'Bankkonto'); if (b < 1900 || b > 1999) throw new ValidationError('Välj ett bankkonto (19xx)'); return b; };
const amt = (input: Record<string, unknown>, k: string, label: string, required = true) => { const s = str(input, k); if (!s) { if (required) throw new ValidationError(`Ange ${label}`); return 0; } const a = parseAmount(s); if (a == null || a < 0 || (required && a === 0)) throw new ValidationError(`Ogiltigt belopp: ${label}`); return a; };
const past = (input: Record<string, unknown>, k: string, label: string) => { const d = date(input, k, label); if (d > today()) throw new ValidationError('Datum framåt i tiden'); return d; };
const kr = (o: number) => (o / 100).toFixed(2).replace('.', ',');
type Order = { id: number; customer: string; title: string; price: number; advance: number; material: number; work: number; hours: number; due_on: string; delivered_on: string | null; last_on: string | null };
const OCOLS = sql`id, customer, title, price::float8 AS price, advance::float8 AS advance, material::float8 AS material, work::float8 AS work, hours::float8 AS hours, to_char(due_on,'YYYY-MM-DD') AS due_on, to_char(delivered_on,'YYYY-MM-DD') AS delivered_on, to_char(last_on,'YYYY-MM-DD') AS last_on`;
const lock = (tx: Tx, companyId: number) => tx`SELECT pg_advisory_xact_lock(hashtext(${'joinery_stock:' + companyId}))`;
async function stockOf(db: Tx | typeof sql, companyId: number) {
  const [s] = await db<{ v: number }[]>`SELECT coalesce(sum(CASE WHEN kind = 'purchase' THEN amount ELSE -amount END),0)::float8 AS v FROM sn_moves WHERE company_id = ${companyId}`; return s.v;
}
async function lastMove(tx: Tx, companyId: number, d: string) {
  const [m] = await tx<{ d: string | null }[]>`SELECT to_char(max(day),'YYYY-MM-DD') AS d FROM sn_moves WHERE company_id = ${companyId}`;
  if (m.d && d < m.d) throw new ValidationError(`Senaste lagerhändelsen är ${m.d} – välj ett senare datum`);
}
async function orderOf(tx: Tx, companyId: number, id: number) {
  const [o] = await tx<Order[]>`SELECT ${OCOLS} FROM sn_orders WHERE id = ${id} AND company_id = ${companyId} FOR UPDATE`;
  if (!o) throw new NotFoundError('Ordern finns inte'); if (o.delivered_on) throw new ConflictError(`${o.title} är redan levererad`); return o;
}

export async function overview(companyId: number) {
  const t = today();
  const [orders, stock, moves] = await Promise.all([
    sql<Order[]>`SELECT ${OCOLS} FROM sn_orders WHERE company_id = ${companyId} AND (delivered_on IS NULL OR delivered_on >= ${addDays(t, -365)}) ORDER BY delivered_on IS NOT NULL, due_on, id LIMIT 200`,
    stockOf(sql, companyId),
    sql<{ id: number; kind: string; what: string; amount: number; day: string }[]>`SELECT id, kind, what, amount::float8 AS amount, to_char(day,'YYYY-MM-DD') AS day FROM sn_moves WHERE company_id = ${companyId} ORDER BY day DESC, id DESC LIMIT 30`,
  ]);
  return { open: orders.filter((o) => !o.delivered_on).map((o) => ({ ...o, cost: o.material + o.work, late: o.due_on < t })),
    delivered: orders.filter((o) => o.delivered_on).map((o) => ({ ...o, cost: o.material + o.work, margin: o.price - o.material - o.work })), stock, moves };
}

export async function order(actor: Actor, input: Record<string, unknown>) {
  const customer = str(input, 'customer', { required: true, label: 'Kund', max: 200 }); const title = str(input, 'title', { required: true, label: 'Order', max: 200 });
  const price = amt(input, 'price', 'priset exklusive moms'); const due = date(input, 'due_on', 'Leverans');
  const [ins] = await sql<{ id: number }[]>`INSERT INTO sn_orders (company_id, customer, title, price, due_on) VALUES (${actor.companyId}, ${customer}, ${title}, ${price}, ${due}) RETURNING id`;
  await auditBy(sql, actor, 'order', 'sn_order', ins.id, { price });
  return title;
}

/** Förskott: momsen redovisas när pengarna kommer in */
export async function advance(actor: Actor, id: number, input: Record<string, unknown>) {
  const gross = amt(input, 'gross', 'förskottet inklusive moms'); const d = past(input, 'day', 'Betald'); const bank = bankOf(input);
  return sql.begin(async (tx) => {
    const o = await orderOf(tx, actor.companyId, id); const r = advanceLines(gross, bank);
    if (o.advance + r.net > o.price) throw new ConflictError(`Förskotten blir större än orderns pris ${kr(o.price)} kr exkl. moms`);
    await ensure(tx, actor.companyId, r.lines);
    await createVoucher(tx, { actor, date: d, description: `Förskott ${o.title}: ${o.customer}`, lines: fromSigned(r.lines), sourceType: 'joinery_advance', sourceId: id });
    await tx`UPDATE sn_orders SET advance = advance + ${r.net}, last_on = GREATEST(coalesce(last_on, ${d}::date), ${d}::date) WHERE id = ${id}`;
    await auditBy(tx, actor, 'advance', 'sn_order', id, { gross });
    return r.vat;
  });
}

export async function purchase(actor: Actor, input: Record<string, unknown>) {
  const what = str(input, 'what', { required: true, label: 'Material', max: 200 }); const gross = amt(input, 'gross', 'beloppet inklusive moms');
  const rate = int(input, 'rate', 'Moms'); if (rate !== 25 && rate !== 0) throw new ValidationError('Välj momssats'); const d = past(input, 'day', 'Datum'); const bank = bankOf(input);
  return sql.begin(async (tx) => {
    await lock(tx, actor.companyId); const r = purchaseLines(gross, rate, bank);
    const [ins] = await tx<{ id: number }[]>`INSERT INTO sn_moves (company_id, kind, what, amount, day) VALUES (${actor.companyId}, 'purchase', ${what}, ${r.net}, ${d}) RETURNING id`;
    await ensure(tx, actor.companyId, r.lines);
    await createVoucher(tx, { actor, date: d, description: `Inköp till lager: ${what}`, lines: fromSigned(r.lines), sourceType: 'joinery_purchase', sourceId: ins.id });
    await auditBy(tx, actor, 'purchase', 'sn_move', ins.id, { gross });
    return r.net;
  });
}

/** Material från lagret till en order */
export async function issue(actor: Actor, id: number, input: Record<string, unknown>) {
  const what = str(input, 'what', { required: true, label: 'Material', max: 200 }); const amount = amt(input, 'amount', 'materialets värde'); const d = past(input, 'day', 'Datum');
  return sql.begin(async (tx) => {
    await lock(tx, actor.companyId); const o = await orderOf(tx, actor.companyId, id); await lastMove(tx, actor.companyId, d); const s = await stockOf(tx, actor.companyId);
    if (amount > s) throw new ConflictError(`Lagret är värt ${kr(s)} kr`);
    const [ins] = await tx<{ id: number }[]>`INSERT INTO sn_moves (company_id, kind, order_id, what, amount, day) VALUES (${actor.companyId}, 'issue', ${id}, ${what}, ${amount}, ${d}) RETURNING id`;
    const l = issueLines(amount); await ensure(tx, actor.companyId, l);
    await createVoucher(tx, { actor, date: d, description: `Material till ${o.title}: ${what}`, lines: fromSigned(l), sourceType: 'joinery_issue', sourceId: ins.id });
    await tx`UPDATE sn_orders SET material = material + ${amount}, last_on = GREATEST(coalesce(last_on, ${d}::date), ${d}::date) WHERE id = ${id}`;
    await auditBy(tx, actor, 'issue', 'sn_order', id, { amount });
    return amount;
  });
}

/** Egna timmar aktiveras på ordern med timkostnaden */
export async function work(actor: Actor, id: number, input: Record<string, unknown>) {
  const hours = parseHours(str(input, 'hours')); if (hours == null) throw new ValidationError('Ange timmar (0–1000)'); const rate = amt(input, 'rate', 'timkostnaden'); const d = past(input, 'day', 'Datum');
  return sql.begin(async (tx) => {
    const o = await orderOf(tx, actor.companyId, id); const amount = hoursCost(hours, rate); const l = workLines(amount); await ensure(tx, actor.companyId, l);
    await createVoucher(tx, { actor, date: d, description: `Arbete ${String(hours).replace('.', ',')} h på ${o.title}`, lines: fromSigned(l), sourceType: 'joinery_work', sourceId: id });
    await tx`UPDATE sn_orders SET work = work + ${amount}, hours = hours + ${hours}, last_on = GREATEST(coalesce(last_on, ${d}::date), ${d}::date) WHERE id = ${id}`;
    await auditBy(tx, actor, 'work', 'sn_order', id, { hours, amount });
    return amount;
  });
}

export async function waste(actor: Actor, input: Record<string, unknown>) {
  const what = str(input, 'what', { required: true, label: 'Material', max: 200 }); const amount = amt(input, 'amount', 'svinnets värde'); const d = past(input, 'day', 'Datum');
  return sql.begin(async (tx) => {
    await lock(tx, actor.companyId); await lastMove(tx, actor.companyId, d); const s = await stockOf(tx, actor.companyId); if (amount > s) throw new ConflictError(`Lagret är värt ${kr(s)} kr`);
    const [ins] = await tx<{ id: number }[]>`INSERT INTO sn_moves (company_id, kind, what, amount, day) VALUES (${actor.companyId}, 'waste', ${what}, ${amount}, ${d}) RETURNING id`;
    const l = wasteLines(amount); await ensure(tx, actor.companyId, l);
    await createVoucher(tx, { actor, date: d, description: `Svinn: ${what}`, lines: fromSigned(l), sourceType: 'joinery_waste', sourceId: ins.id });
    await auditBy(tx, actor, 'waste', 'sn_move', ins.id, { amount });
    return amount;
  });
}

/** Leverans: resten faktureras, förskottet räknas av och orderns kostnad förs till kostnad sålda order */
export async function deliver(actor: Actor, id: number, input: Record<string, unknown>) {
  const d = past(input, 'day', 'Levererad');
  return sql.begin(async (tx) => {
    const o = await orderOf(tx, actor.companyId, id); if (o.last_on && d < o.last_on) throw new ValidationError(`Senaste händelsen på ordern är ${o.last_on} – välj ett senare datum`);
    const r = deliveryLines({ price: o.price, advance: o.advance, cost: o.material + o.work }); await ensure(tx, actor.companyId, r.lines);
    await createVoucher(tx, { actor, date: d, description: `Leverans ${o.title}: ${o.customer}`, lines: fromSigned(r.lines), sourceType: 'joinery_delivery', sourceId: id });
    await tx`UPDATE sn_orders SET delivered_on = ${d} WHERE id = ${id}`;
    await auditBy(tx, actor, 'deliver', 'sn_order', id, { invoice: r.invoice, margin: r.margin });
    return { invoice: r.invoice, margin: r.margin };
  });
}

/** Att göra: order som passerat leveransdatum utan att levereras */
export async function todoCount(companyId: number) {
  const [r] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM sn_orders WHERE company_id = ${companyId} AND delivered_on IS NULL AND due_on < ${today()}`; return r.n;
}
