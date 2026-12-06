import 'server-only';
import { sql, type Tx } from '@/lib/db';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors';
import { auditBy } from '@/lib/server/audit';
import { createVoucher } from '@/lib/server/ledger';
import { fromSigned } from '@/lib/ledger-lines';
import { parseAmount } from '@/lib/money';
import { monthEnd, today } from '@/lib/format';
import { date, int, str } from './input';
import type { Actor } from './actor';
import { ACCOUNTS, cakePickupLines, dayLines, depositLines, noShowLines, wholesaleLines } from '@/lib/bakery';

const NAMES: Record<number, string> = { [ACCOUNTS.shop]: 'Försäljning bageributik, 12 % moms', [ACCOUNTS.cafe]: 'Caféförsäljning, 12 % moms', [ACCOUNTS.other]: 'Övrig försäljning bageri, 25 % moms', [ACCOUNTS.wholesale]: 'Grossistförsäljning bröd, 12 % moms',
  [ACCOUNTS.cake]: 'Tårtor och beställningar, 12 % moms', [ACCOUNTS.vat12]: 'Utgående moms 12 %', [ACCOUNTS.vat25]: 'Utgående moms 25 %', [ACCOUNTS.receivable]: 'Kundfordringar', [ACCOUNTS.deposit]: 'Handpenningar tårtbeställningar' };
const ensure = async (tx: Tx, companyId: number, lines: { account: number }[]) => { for (const l of lines) if (NAMES[l.account]) await tx`INSERT INTO accounts (company_id, number, name) VALUES (${companyId}, ${l.account}, ${NAMES[l.account]}) ON CONFLICT DO NOTHING`; };
const bankOf = (input: Record<string, unknown>) => { const b = int(input, 'bank_account', 'Bankkonto'); if (b < 1900 || b > 1999) throw new ValidationError('Välj ett bankkonto (19xx)'); return b; };
const amt = (input: Record<string, unknown>, k: string, label: string, required = true) => { const s = str(input, k); if (!s) { if (required) throw new ValidationError(`Ange ${label}`); return 0; } const a = parseAmount(s); if (a == null || a < 0 || (required && a === 0)) throw new ValidationError(`Ogiltigt belopp: ${label}`); return a; };
const past = (input: Record<string, unknown>, k: string, label: string) => { const d = date(input, k, label); if (d > today()) throw new ValidationError('Datum framåt i tiden'); return d; };
const isPeriod = (p: string) => /^\d{4}-(0[1-9]|1[0-2])$/.test(p);
const prevPeriod = (t: string) => { const [y, m] = t.split('-').map(Number); return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`; };

type Day = { id: number; day: string; shop: number; cafe: number; other: number };
type Delivery = { id: number; customer: string; delivered_on: string; net: number; returned: number; invoice_id: number | null };
type Order = { id: number; customer: string; item: string; pickup_on: string; gross: number; deposit: number; picked_on: string | null; no_show_on: string | null };
const ORD = sql`id, customer, item, to_char(pickup_on,'YYYY-MM-DD') AS pickup_on, gross::float8 AS gross, deposit::float8 AS deposit, to_char(picked_on,'YYYY-MM-DD') AS picked_on, to_char(no_show_on,'YYYY-MM-DD') AS no_show_on`;

export async function overview(companyId: number) {
  const t = today(), prev = prevPeriod(t);
  const [days, deliveries, orders] = await Promise.all([
    sql<Day[]>`SELECT id, to_char(day,'YYYY-MM-DD') AS day, shop::float8 AS shop, cafe::float8 AS cafe, other::float8 AS other FROM bakery_days WHERE company_id = ${companyId} ORDER BY day DESC LIMIT 31`,
    sql<Delivery[]>`SELECT id, customer, to_char(delivered_on,'YYYY-MM-DD') AS delivered_on, net::float8 AS net, returned::float8 AS returned, invoice_id FROM bakery_deliveries
      WHERE company_id = ${companyId} AND (invoice_id IS NULL OR delivered_on > current_date - 62) ORDER BY delivered_on DESC, id DESC LIMIT 300`,
    sql<Order[]>`SELECT ${ORD} FROM bakery_orders WHERE company_id = ${companyId} ORDER BY (picked_on IS NULL AND no_show_on IS NULL) DESC, pickup_on, id LIMIT 200`,
  ]);
  const open = deliveries.filter((d) => !d.invoice_id);
  const customers = [...new Set(open.map((d) => d.customer))].map((c) => {
    const rows = open.filter((d) => d.customer === c && d.delivered_on.slice(0, 7) <= prev);
    return { customer: c, periods: [...new Set(rows.map((d) => d.delivered_on.slice(0, 7)))].sort(), net: rows.reduce((s, d) => s + d.net - d.returned, 0) };
  }).filter((c) => c.periods.length);
  return { days, deliveries, orders: orders.map((o) => ({ ...o, open: !o.picked_on && !o.no_show_on, noShowable: !o.picked_on && !o.no_show_on && o.pickup_on < t })), customers };
}

export async function bookDay(actor: Actor, input: Record<string, unknown>) {
  const d = past(input, 'day', 'Datum');
  const shop = amt(input, 'shop', 'butiksförsäljningen', false), cafe = amt(input, 'cafe', 'caféförsäljningen', false), other = amt(input, 'other', 'övrig försäljning', false);
  if (!shop && !cafe && !other) throw new ValidationError('Dagen har inga belopp att bokföra');
  const bank = bankOf(input);
  return sql.begin(async (tx) => {
    const ins = await tx<{ id: number }[]>`INSERT INTO bakery_days (company_id, day, shop, cafe, other) VALUES (${actor.companyId}, ${d}, ${shop}, ${cafe}, ${other}) ON CONFLICT (company_id, day) DO NOTHING RETURNING id`;
    if (!ins.length) throw new ConflictError('Dagen är redan bokförd');
    const r = dayLines({ shop, cafe, other, bank });
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `Dagskassa bageri ${d}`, lines: fromSigned(r.lines), sourceType: 'bakery_day', sourceId: ins[0].id });
    await tx`UPDATE bakery_days SET voucher_id = ${v.id} WHERE id = ${ins[0].id}`;
    await auditBy(tx, actor, 'create', 'bakery_day', ins[0].id, { shop, cafe, other });
    return r.vat;
  });
}

/** Grossistleverans – bokförs först vid månadsfaktureringen */
export async function addDelivery(actor: Actor, input: Record<string, unknown>) {
  const customer = str(input, 'customer', { required: true, label: 'Kund', max: 200 });
  const d = past(input, 'delivered_on', 'Datum'); const net = amt(input, 'net', 'leveransens värde exklusive moms');
  return sql.begin(async (tx) => {
    await tx`SELECT pg_advisory_xact_lock(hashtext(${'bakery_wholesale:' + actor.companyId + ':' + customer}))`;
    const [inv] = await tx<{ id: number }[]>`SELECT id FROM bakery_invoices WHERE company_id = ${actor.companyId} AND customer = ${customer} AND period = ${d.slice(0, 7)}`;
    if (inv) throw new ValidationError('Kunden är redan fakturerad för den månaden');
    const [r] = await tx<{ id: number }[]>`INSERT INTO bakery_deliveries (company_id, customer, delivered_on, net) VALUES (${actor.companyId}, ${customer}, ${d}, ${net}) RETURNING id`;
    await auditBy(tx, actor, 'create', 'bakery_delivery', r.id, { net });
  });
}

/** Osålt bröd i retur – dras av innan leveransen faktureras */
export async function setReturn(actor: Actor, id: number, input: Record<string, unknown>) {
  const returned = amt(input, 'returned', 'returen exklusive moms', false);
  return sql.begin(async (tx) => {
    const [d] = await tx<Delivery[]>`SELECT id, customer, to_char(delivered_on,'YYYY-MM-DD') AS delivered_on, net::float8 AS net, returned::float8 AS returned, invoice_id FROM bakery_deliveries WHERE id = ${id} AND company_id = ${actor.companyId} FOR UPDATE`;
    if (!d) throw new NotFoundError('Leveransen');
    if (d.invoice_id) throw new ConflictError('Leveransen är redan fakturerad');
    if (returned > d.net) throw new ValidationError('Returen kan inte vara större än leveransen');
    await tx`UPDATE bakery_deliveries SET returned = ${returned} WHERE id = ${id}`;
    await auditBy(tx, actor, 'return', 'bakery_delivery', id, { returned });
  });
}

/** Månadsfaktura per grossistkund: levererat minus returer under månaden */
export async function invoiceCustomer(actor: Actor, input: Record<string, unknown>) {
  const customer = str(input, 'customer', { required: true, label: 'Kund', max: 200 }); const period = str(input, 'period');
  if (!isPeriod(period)) throw new ValidationError('Ange månad (ÅÅÅÅ-MM)');
  if (period >= today().slice(0, 7)) throw new ValidationError('Månaden är inte slut än');
  return sql.begin(async (tx) => {
    await tx`SELECT pg_advisory_xact_lock(hashtext(${'bakery_wholesale:' + actor.companyId + ':' + customer}))`;
    const rows = await tx<Delivery[]>`SELECT id, customer, to_char(delivered_on,'YYYY-MM-DD') AS delivered_on, net::float8 AS net, returned::float8 AS returned, invoice_id FROM bakery_deliveries
      WHERE company_id = ${actor.companyId} AND customer = ${customer} AND invoice_id IS NULL AND to_char(delivered_on,'YYYY-MM') = ${period} FOR UPDATE`;
    const net = rows.reduce((s, d) => s + d.net - d.returned, 0);
    if (!rows.length) throw new ValidationError('Inga ofakturerade leveranser den månaden');
    if (net <= 0) throw new ValidationError('Allt levererat bröd har returnerats');
    const l = wholesaleLines(net);
    const ins = await tx<{ id: number }[]>`INSERT INTO bakery_invoices (company_id, customer, period, net, vat) VALUES (${actor.companyId}, ${customer}, ${period}, ${net}, ${l.vat}) ON CONFLICT (company_id, customer, period) DO NOTHING RETURNING id`;
    if (!ins.length) throw new ConflictError('Kunden är redan fakturerad för månaden');
    await ensure(tx, actor.companyId, l.lines);
    const v = await createVoucher(tx, { actor, date: monthEnd(period), description: `Grossistfaktura bröd ${period}: ${customer}`, lines: fromSigned(l.lines), sourceType: 'bakery_invoice', sourceId: ins[0].id });
    await tx`UPDATE bakery_invoices SET voucher_id = ${v.id} WHERE id = ${ins[0].id}`;
    await tx`UPDATE bakery_deliveries SET invoice_id = ${ins[0].id} WHERE id IN ${tx(rows.map((d) => d.id))}`;
    await auditBy(tx, actor, 'invoice', 'bakery_invoice', ins[0].id, { net });
    return net + l.vat;
  });
}

/** Tårtbeställning, ev. med handpenning */
export async function addOrder(actor: Actor, input: Record<string, unknown>) {
  const customer = str(input, 'customer', { required: true, label: 'Kund', max: 200 }); const item = str(input, 'item', { required: true, label: 'Beställning', max: 200 });
  const pickup = date(input, 'pickup_on', 'Hämtdag'); const gross = amt(input, 'gross', 'priset inklusive moms'); const deposit = amt(input, 'deposit', 'handpenningen', false);
  if (deposit > gross) throw new ValidationError('Handpenningen kan inte vara större än priset');
  const d = today();
  return sql.begin(async (tx) => {
    const [row] = await tx<{ id: number }[]>`INSERT INTO bakery_orders (company_id, customer, item, pickup_on, gross, deposit) VALUES (${actor.companyId}, ${customer}, ${item}, ${pickup}, ${gross}, ${deposit}) RETURNING id`;
    if (deposit) {
      const r = depositLines(deposit, bankOf(input));
      await ensure(tx, actor.companyId, r.lines);
      const v = await createVoucher(tx, { actor, date: d, description: `Handpenning ${item}: ${customer}`, lines: fromSigned(r.lines), sourceType: 'bakery_deposit', sourceId: row.id });
      await tx`UPDATE bakery_orders SET voucher_id = ${v.id} WHERE id = ${row.id}`;
    }
    await auditBy(tx, actor, 'create', 'bakery_order', row.id, { gross, deposit });
  });
}

const lockOrder = async (tx: Tx, actor: Actor, id: number) => {
  const [o] = await tx<Order[]>`SELECT ${ORD} FROM bakery_orders WHERE id = ${id} AND company_id = ${actor.companyId} FOR UPDATE`;
  if (!o) throw new NotFoundError('Beställningen');
  if (o.picked_on || o.no_show_on) throw new ConflictError('Beställningen är redan avslutad');
  return o;
};

export async function pickupOrder(actor: Actor, id: number, input: Record<string, unknown>) {
  const d = past(input, 'date', 'Datum');
  return sql.begin(async (tx) => {
    const o = await lockOrder(tx, actor, id);
    const r = cakePickupLines({ gross: o.gross, deposit: o.deposit, bank: o.gross > o.deposit ? bankOf(input) : 1930 });
    await ensure(tx, actor.companyId, r.lines);
    await createVoucher(tx, { actor, date: d, description: `Hämtad beställning ${o.item}: ${o.customer}`, lines: fromSigned(r.lines), sourceType: 'bakery_pickup', sourceId: id });
    await tx`UPDATE bakery_orders SET picked_on = ${d} WHERE id = ${id}`;
    await auditBy(tx, actor, 'pickup', 'bakery_order', id, {});
    return r.due;
  });
}

/** Ej hämtad efter hämtdagen: handpenningen intäktsförs */
export async function noShow(actor: Actor, id: number, input: Record<string, unknown>) {
  const d = past(input, 'date', 'Datum');
  return sql.begin(async (tx) => {
    const o = await lockOrder(tx, actor, id);
    if (d <= o.pickup_on) throw new ValidationError('Beställningen kan markeras som ej hämtad först dagen efter hämtdagen');
    let net = 0;
    if (o.deposit) {
      const r = noShowLines(o.deposit); net = r.net;
      await ensure(tx, actor.companyId, r.lines);
      await createVoucher(tx, { actor, date: d, description: `Ej hämtad beställning ${o.item}: handpenningen intäktsförs`, lines: fromSigned(r.lines), sourceType: 'bakery_no_show', sourceId: id });
    }
    await tx`UPDATE bakery_orders SET no_show_on = ${d} WHERE id = ${id}`;
    await auditBy(tx, actor, 'no_show', 'bakery_order', id, {});
    return net;
  });
}

/** Att göra: grossistkunder med ofakturerade leveranser från tidigare månader */
export async function todoCount(companyId: number) {
  const [r] = await sql<{ n: number }[]>`SELECT count(DISTINCT customer)::int AS n FROM bakery_deliveries WHERE company_id = ${companyId} AND invoice_id IS NULL AND delivered_on < ${today().slice(0, 7) + '-01'}`;
  return r.n;
}
