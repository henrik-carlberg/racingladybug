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
import { ACCOUNTS, KINDS, UNCOLLECTED_DAYS, type Kind, deliveryLines, depositLines, fabricLines, sellableFrom, surplusPaidLines, uncollectedSale } from '@/lib/tailor';

const NAMES: Record<number, string> = { [ACCOUNTS.sales]: 'Skrädderi och ändringssömnad, 25 % moms', [ACCOUNTS.fabric]: 'Lager tyg', [ACCOUNTS.cogs]: 'Tyg och material', [ACCOUNTS.deposit]: 'Förskott beställningar',
  [ACCOUNTS.surplus]: 'Skuld till kund – sålt ej uthämtat gods', [ACCOUNTS.vat25]: 'Utgående moms 25 %', [ACCOUNTS.inVat]: 'Ingående moms', [ACCOUNTS.receivable]: 'Kundfordringar' };
const ensure = async (tx: Tx, companyId: number, lines: { account: number }[]) => { for (const l of lines) if (NAMES[l.account]) await tx`INSERT INTO accounts (company_id, number, name) VALUES (${companyId}, ${l.account}, ${NAMES[l.account]}) ON CONFLICT DO NOTHING`; };
const bankOf = (input: Record<string, unknown>) => { const b = int(input, 'bank_account', 'Bankkonto'); if (b < 1900 || b > 1999) throw new ValidationError('Välj ett bankkonto (19xx)'); return b; };
const amt = (input: Record<string, unknown>, k: string, label: string, required = true) => { const s = str(input, k); if (!s) { if (required) throw new ValidationError(`Ange ${label}`); return 0; } const a = parseAmount(s); if (a == null || a < 0 || (required && a === 0)) throw new ValidationError(`Ogiltigt belopp: ${label}`); return a; };
const past = (input: Record<string, unknown>, k: string, label: string) => { const d = date(input, k, label); if (d > today()) throw new ValidationError('Datum framåt i tiden'); return d; };
type Order = { id: number; kind: Kind; customer: string; garment: string; price: number; deposit: number; fabric: number; fittings: number; ordered_on: string; ready_on: string | null; notice_on: string | null;
  collected_on: string | null; sold_on: string | null; surplus: number; surplus_paid: boolean };
const COLS = sql`id, kind, customer, garment, price::float8 AS price, deposit::float8 AS deposit, fabric::float8 AS fabric, fittings, to_char(ordered_on,'YYYY-MM-DD') AS ordered_on, to_char(ready_on,'YYYY-MM-DD') AS ready_on,
  to_char(notice_on,'YYYY-MM-DD') AS notice_on, to_char(collected_on,'YYYY-MM-DD') AS collected_on, to_char(sold_on,'YYYY-MM-DD') AS sold_on, surplus::float8 AS surplus, surplus_paid`;
const orderFor = async (tx: Tx, companyId: number, id: number) => {
  const [o] = await tx<Order[]>`SELECT ${COLS} FROM tl_orders WHERE id = ${id} AND company_id = ${companyId} FOR UPDATE`;
  if (!o) throw new NotFoundError('Beställningen finns inte'); if (o.collected_on || o.sold_on) throw new ConflictError('Plagget är redan hämtat eller sålt'); return o;
};
const status = (o: Order, t: string) => o.collected_on ? 'collected' : o.sold_on ? 'sold' : !o.ready_on ? 'open' : o.notice_on ? (sellableFrom(o.notice_on) <= t ? 'sellable' : 'noticed') : o.ready_on < addDays(t, -UNCOLLECTED_DAYS) ? 'uncollected' : 'ready';

export async function overview(companyId: number) {
  const t = today();
  const rows = await sql<Order[]>`SELECT ${COLS} FROM tl_orders WHERE company_id = ${companyId} AND ((collected_on IS NULL AND sold_on IS NULL) OR (surplus > 0 AND NOT surplus_paid) OR coalesce(collected_on, sold_on) >= ${addDays(t, -60)})
    ORDER BY (collected_on IS NULL AND sold_on IS NULL) DESC, ordered_on DESC, id DESC LIMIT 200`;
  return rows.map((o) => ({ ...o, status: status(o, t), sellableFrom: o.notice_on ? sellableFrom(o.notice_on) : null }));
}

/** Ny beställning: förskott som skuld och inköpt tyg till lager */
export async function create(actor: Actor, input: Record<string, unknown>) {
  const kind = str(input, 'kind') as Kind; if (!(kind in KINDS)) throw new ValidationError('Välj typ av beställning');
  const customer = str(input, 'customer', { required: true, label: 'Kund', max: 200 }); const garment = str(input, 'garment', { required: true, label: 'Plagg', max: 200 });
  const price = amt(input, 'price', 'priset inklusive moms'); const deposit = amt(input, 'deposit', 'förskottet', false); if (deposit > price) throw new ValidationError('Förskottet är större än priset');
  const fabricGross = amt(input, 'fabric', 'tyget inklusive moms', false); const d = past(input, 'ordered_on', 'Beställd'); const bank = deposit || fabricGross ? bankOf(input) : 1930;
  return sql.begin(async (tx) => {
    const f = fabricGross ? fabricLines(fabricGross, bank) : null;
    const [ins] = await tx<{ id: number }[]>`INSERT INTO tl_orders (company_id, kind, customer, garment, price, deposit, fabric, ordered_on) VALUES (${actor.companyId}, ${kind}, ${customer}, ${garment}, ${price}, ${deposit}, ${f?.net ?? 0}, ${d}) RETURNING id`;
    if (deposit) { const l = depositLines(deposit, bank); await ensure(tx, actor.companyId, l);
      await createVoucher(tx, { actor, date: d, description: `Förskott ${garment}: ${customer}`, lines: fromSigned(l), sourceType: 'tailor_deposit', sourceId: ins.id }); }
    if (f) { await ensure(tx, actor.companyId, f.lines);
      await createVoucher(tx, { actor, date: d, description: `Tyg till ${garment}: ${customer}`, lines: fromSigned(f.lines), sourceType: 'tailor_fabric', sourceId: ins.id }); }
    await auditBy(tx, actor, 'create', 'tl_order', ins.id, { price, deposit, fabric: f?.net ?? 0 });
    return garment;
  });
}

export async function fitting(actor: Actor, id: number) {
  const [r] = await sql<{ fittings: number }[]>`UPDATE tl_orders SET fittings = fittings + 1 WHERE id = ${id} AND company_id = ${actor.companyId} AND ready_on IS NULL AND kind = 'measure' RETURNING fittings`;
  if (!r) throw new ConflictError('Beställningen finns inte eller är redan klar');
  await auditBy(sql, actor, 'fitting', 'tl_order', id, { fittings: r.fittings });
  return r.fittings;
}

export async function ready(actor: Actor, id: number, input: Record<string, unknown>) {
  const d = past(input, 'date', 'Klar');
  const [r] = await sql<{ garment: string }[]>`UPDATE tl_orders SET ready_on = ${d} WHERE id = ${id} AND company_id = ${actor.companyId} AND ready_on IS NULL AND ordered_on <= ${d} RETURNING garment`;
  if (!r) throw new ConflictError('Beställningen finns inte, är redan klar eller klardatum är före beställningen');
  await auditBy(sql, actor, 'ready', 'tl_order', id, {});
  return r.garment;
}

export async function collect(actor: Actor, id: number, input: Record<string, unknown>) {
  const d = past(input, 'date', 'Hämtad'); const bank = bankOf(input);
  return sql.begin(async (tx) => {
    const o = await orderFor(tx, actor.companyId, id); if (!o.ready_on) throw new ConflictError('Plagget är inte klart'); if (d < o.ready_on) throw new ValidationError('Hämtdatum före klardatum');
    const r = deliveryLines(o.price, o.deposit, o.fabric, bank); await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `${KINDS[o.kind]} ${o.garment}: ${o.customer}`, lines: fromSigned(r.lines), sourceType: 'tailor_delivery', sourceId: id });
    await tx`UPDATE tl_orders SET collected_on = ${d}, voucher_id = ${v.id} WHERE id = ${id}`;
    await auditBy(tx, actor, 'collect', 'tl_order', id, { price: o.price });
    return r.due;
  });
}

/** Underrättelse till kunden om att plagget säljs om det inte hämtas */
export async function notice(actor: Actor, id: number, input: Record<string, unknown>) {
  const d = past(input, 'date', 'Underrättad');
  const [r] = await sql<{ garment: string }[]>`UPDATE tl_orders SET notice_on = ${d} WHERE id = ${id} AND company_id = ${actor.companyId} AND ready_on IS NOT NULL AND ready_on <= ${d} AND notice_on IS NULL
    AND collected_on IS NULL AND sold_on IS NULL RETURNING garment`;
  if (!r) throw new ConflictError('Plagget är inte klart, redan hämtat eller kunden är redan underrättad');
  await auditBy(sql, actor, 'notice', 'tl_order', id, { notice_on: d });
  return sellableFrom(d);
}

/** Försäljning av plagg som inte hämtats – tidigast tre månader efter underrättelsen */
export async function sellUncollected(actor: Actor, id: number, input: Record<string, unknown>) {
  const proceeds = amt(input, 'proceeds', 'köpeskillingen inklusive moms'); const d = past(input, 'date', 'Sålt'); const bank = bankOf(input);
  return sql.begin(async (tx) => {
    const o = await orderFor(tx, actor.companyId, id); if (!o.notice_on) throw new ConflictError('Kunden måste underrättas innan plagget får säljas');
    const from = sellableFrom(o.notice_on); if (d < from) throw new ConflictError(`Plagget får säljas tidigast ${from}`);
    const r = uncollectedSale(proceeds, o.price, o.deposit, o.fabric, bank); await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `Försäljning ej uthämtat ${o.garment}: ${o.customer}${r.surplus ? ' – överskott till kunden' : ''}`, lines: fromSigned(r.lines), sourceType: 'tailor_uncollected', sourceId: id });
    await tx`UPDATE tl_orders SET sold_on = ${d}, surplus = ${r.surplus}, voucher_id = ${v.id} WHERE id = ${id}`;
    await auditBy(tx, actor, 'sell_uncollected', 'tl_order', id, { proceeds, surplus: r.surplus });
    return r.surplus;
  });
}

export async function paySurplus(actor: Actor, id: number, input: Record<string, unknown>) {
  const d = past(input, 'date', 'Utbetalt'); const bank = bankOf(input);
  return sql.begin(async (tx) => {
    const [o] = await tx<{ customer: string; garment: string; surplus: number; surplus_paid: boolean; sold_on: string | null }[]>`SELECT customer, garment, surplus::float8 AS surplus, surplus_paid, to_char(sold_on,'YYYY-MM-DD') AS sold_on
      FROM tl_orders WHERE id = ${id} AND company_id = ${actor.companyId} FOR UPDATE`;
    if (!o) throw new NotFoundError('Beställningen finns inte'); if (!o.surplus || o.surplus_paid) throw new ConflictError('Det finns inget överskott att betala ut');
    if (o.sold_on && d < o.sold_on) throw new ValidationError('Utbetalning före försäljningen');
    const l = surplusPaidLines(o.surplus, bank); await ensure(tx, actor.companyId, l);
    await createVoucher(tx, { actor, date: d, description: `Överskott ej uthämtat ${o.garment}: ${o.customer}`, lines: fromSigned(l), sourceType: 'tailor_surplus', sourceId: id });
    await tx`UPDATE tl_orders SET surplus_paid = true WHERE id = ${id}`;
    await auditBy(tx, actor, 'pay_surplus', 'tl_order', id, { surplus: o.surplus });
    return o.surplus;
  });
}

/** Att göra: klara plagg som inte hämtats på 90 dagar utan underrättelse, och underrättade plagg som nu får säljas */
export async function todoCount(companyId: number) {
  const t = today();
  const rows = await sql<{ ready_on: string; notice_on: string | null }[]>`SELECT to_char(ready_on,'YYYY-MM-DD') AS ready_on, to_char(notice_on,'YYYY-MM-DD') AS notice_on FROM tl_orders
    WHERE company_id = ${companyId} AND ready_on IS NOT NULL AND collected_on IS NULL AND sold_on IS NULL`;
  return rows.filter((r) => (r.notice_on ? sellableFrom(r.notice_on) <= t : r.ready_on < addDays(t, -UNCOLLECTED_DAYS))).length;
}
