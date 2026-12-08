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
import { ACCOUNTS, CATEGORIES, SELL_AFTER_DAYS, UNCOLLECTED_DAYS, collectLines, unclaimedLines, type Category } from '@/lib/repair';

const NAMES: Record<number, string> = { [ACCOUNTS.repair12]: 'Reparationer, 12 % moms', [ACCOUNTS.repair25]: 'Reparationer, 25 % moms', [ACCOUNTS.goods]: 'Försäljning varor, 25 % moms',
  [ACCOUNTS.surplus]: 'Överskott från sålda ej uthämtade saker, skuld till kund', [ACCOUNTS.vat12]: 'Utgående moms 12 %', [ACCOUNTS.vat25]: 'Utgående moms 25 %' };
const ensure = async (tx: Tx, companyId: number, lines: { account: number }[]) => { for (const l of lines) if (NAMES[l.account]) await tx`INSERT INTO accounts (company_id, number, name) VALUES (${companyId}, ${l.account}, ${NAMES[l.account]}) ON CONFLICT DO NOTHING`; };
const bankOf = (input: Record<string, unknown>) => { const b = int(input, 'bank_account', 'Bankkonto'); if (b < 1900 || b > 1999) throw new ValidationError('Välj ett bankkonto (19xx)'); return b; };
const amt = (input: Record<string, unknown>, k: string, label: string, required = true) => { const s = str(input, k); if (!s) { if (required) throw new ValidationError(`Ange ${label}`); return 0; } const a = parseAmount(s); if (a == null || a < 0 || (required && a === 0)) throw new ValidationError(`Ogiltigt belopp: ${label}`); return a; };
const past = (input: Record<string, unknown>, k: string, label: string) => { const d = date(input, k, label); if (d > today()) throw new ValidationError('Datum framåt i tiden'); return d; };

type Order = { id: number; customer: string; item: string; category: Category; price: number; received_on: string; notified_on: string | null; collected_on: string | null; goods: number; sold_on: string | null; sale_price: number | null; surplus: number };
const O = sql`id, customer, item, category, price::float8 AS price, to_char(received_on,'YYYY-MM-DD') AS received_on, to_char(notified_on,'YYYY-MM-DD') AS notified_on, to_char(collected_on,'YYYY-MM-DD') AS collected_on,
  goods::float8 AS goods, to_char(sold_on,'YYYY-MM-DD') AS sold_on, sale_price::float8 AS sale_price, surplus::float8 AS surplus`;
const lock = async (tx: Tx, actor: Actor, id: number) => {
  const [o] = await tx<Order[]>`SELECT ${O} FROM rp_orders WHERE id = ${id} AND company_id = ${actor.companyId} FOR UPDATE`;
  if (!o) throw new NotFoundError('Ordern');
  if (o.collected_on || o.sold_on) throw new ConflictError('Ordern är redan avslutad');
  return o;
};

export async function overview(companyId: number) {
  const t = today();
  const rows = await sql<Order[]>`SELECT ${O} FROM rp_orders WHERE company_id = ${companyId} AND ((collected_on IS NULL AND sold_on IS NULL) OR coalesce(collected_on, sold_on) >= ${addDays(t, -60)})
    ORDER BY (collected_on IS NULL AND sold_on IS NULL) DESC, received_on, id LIMIT 300`;
  return { orders: rows.map((o) => { const open = !o.collected_on && !o.sold_on; return { ...o, open, uncollected: open && o.received_on < addDays(t, -UNCOLLECTED_DAYS), sellable: open && !!o.notified_on && o.notified_on <= addDays(t, -SELL_AFTER_DAYS), sellFrom: o.notified_on ? addDays(o.notified_on, SELL_AFTER_DAYS) : null }; }) };
}

export async function createOrder(actor: Actor, input: Record<string, unknown>) {
  const customer = str(input, 'customer', { required: true, label: 'Kund', max: 200 }); const item = str(input, 'item', { required: true, label: 'Sak', max: 200 });
  const category = str(input, 'category') as Category; if (!(category in CATEGORIES)) throw new ValidationError('Välj typ av reparation');
  const price = amt(input, 'price', 'priset inklusive moms'); const received = past(input, 'received_on', 'Inlämnad');
  const [r] = await sql<{ id: number }[]>`INSERT INTO rp_orders (company_id, customer, item, category, price, received_on) VALUES (${actor.companyId}, ${customer}, ${item}, ${category}, ${price}, ${received}) RETURNING id`;
  await auditBy(sql, actor, 'create', 'rp_order', r.id, { category, price });
  return r.id;
}

/** Kunden hämtar: reparationen och eventuella nya varor betalas */
export async function collect(actor: Actor, id: number, input: Record<string, unknown>) {
  const goods = amt(input, 'goods', 'varor', false); const d = past(input, 'date', 'Datum'); const bank = bankOf(input);
  return sql.begin(async (tx) => {
    const o = await lock(tx, actor, id);
    if (d < o.received_on) throw new ValidationError('Uthämtning före inlämning');
    const r = collectLines(o.category, o.price, goods, bank);
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `Reparation ${o.id}: ${o.item} (${o.customer})`, lines: fromSigned(r.lines), sourceType: 'repair_collect', sourceId: id });
    await tx`UPDATE rp_orders SET collected_on = ${d}, goods = ${goods}, voucher_id = ${v.id} WHERE id = ${id}`;
    await auditBy(tx, actor, 'collect', 'rp_order', id, { goods });
    return r;
  });
}

/** Underrättelse till kunden om att saken kan säljas om den inte hämtas */
export async function notify(actor: Actor, id: number, input: Record<string, unknown>) {
  const d = past(input, 'date', 'Datum');
  return sql.begin(async (tx) => {
    const o = await lock(tx, actor, id);
    if (o.notified_on) throw new ConflictError('Kunden är redan underrättad');
    if (d < o.received_on) throw new ValidationError('Underrättelse före inlämning');
    await tx`UPDATE rp_orders SET notified_on = ${d} WHERE id = ${id}`;
    await auditBy(tx, actor, 'notify', 'rp_order', id, {});
    return addDays(d, SELL_AFTER_DAYS);
  });
}

/** Försäljning av ej uthämtad sak tidigast tre månader efter underrättelsen */
export async function sellUnclaimed(actor: Actor, id: number, input: Record<string, unknown>) {
  const sale = amt(input, 'sale_price', 'försäljningspriset'); const d = past(input, 'date', 'Datum'); const bank = bankOf(input);
  return sql.begin(async (tx) => {
    const o = await lock(tx, actor, id);
    if (!o.notified_on) throw new ValidationError('Underrätta kunden innan saken säljs');
    if (d < addDays(o.notified_on, SELL_AFTER_DAYS)) throw new ValidationError(`Saken får säljas tidigast ${addDays(o.notified_on, SELL_AFTER_DAYS)}, tre månader efter underrättelsen`);
    const r = unclaimedLines(o.category, o.price, sale, bank);
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `Försäljning ej uthämtad: ${o.item} (order ${o.id})`, lines: fromSigned(r.lines), sourceType: 'repair_unclaimed', sourceId: id });
    await tx`UPDATE rp_orders SET sold_on = ${d}, sale_price = ${sale}, surplus = ${r.surplus}, voucher_id = ${v.id} WHERE id = ${id}`;
    await auditBy(tx, actor, 'sell', 'rp_order', id, { sale, surplus: r.surplus });
    return r;
  });
}

/** Att göra: saker som inte har hämtats inom 30 dagar */
export async function todoCount(companyId: number) {
  const [r] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM rp_orders WHERE company_id = ${companyId} AND collected_on IS NULL AND sold_on IS NULL AND received_on < ${addDays(today(), -UNCOLLECTED_DAYS)}`;
  return r.n;
}
