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
import { ACCOUNTS, MEASURE_DAYS, PRODUCTS, amountOf, parseM3, saleLines, timberLines, yieldPct, type Product } from '@/lib/sawmill';

const NAMES: Record<number, string> = { [ACCOUNTS.timber]: 'Inköp timmer', [ACCOUNTS.sawn]: 'Försäljning sågade trävaror, 25 % moms', [ACCOUNTS.byproducts]: 'Försäljning biprodukter, 25 % moms',
  [ACCOUNTS.vat25]: 'Utgående moms 25 %', [ACCOUNTS.inVat]: 'Ingående moms', [ACCOUNTS.receivable]: 'Kundfordringar' };
const ensure = async (tx: Tx, companyId: number, lines: { account: number }[]) => { for (const l of lines) if (NAMES[l.account]) await tx`INSERT INTO accounts (company_id, number, name) VALUES (${companyId}, ${l.account}, ${NAMES[l.account]}) ON CONFLICT DO NOTHING`; };
const bankOf = (input: Record<string, unknown>) => { const b = int(input, 'bank_account', 'Bankkonto'); if (b < 1900 || b > 1999) throw new ValidationError('Välj ett bankkonto (19xx)'); return b; };
const amt = (input: Record<string, unknown>, k: string, label: string, required = true) => { const s = str(input, k); if (!s) { if (required) throw new ValidationError(`Ange ${label}`); return 0; } const a = parseAmount(s); if (a == null || a < 0 || (required && a === 0)) throw new ValidationError(`Ogiltigt belopp: ${label}`); return a; };
const past = (input: Record<string, unknown>, k: string, label: string) => { const d = date(input, k, label); if (d > today()) throw new ValidationError('Datum framåt i tiden'); return d; };
const m3s = (n: number) => String(Math.round(n * 100) / 100).replace('.', ',');

async function stock(db: Tx | typeof sql, companyId: number) {
  const [s] = await db<{ logs: number; sawn: number }[]>`SELECT
    ((SELECT coalesce(sum(m3),0) FROM sw_deliveries WHERE company_id = ${companyId} AND measured_on IS NOT NULL) - (SELECT coalesce(sum(logs_m3),0) FROM sw_batches WHERE company_id = ${companyId}))::float8 AS logs,
    ((SELECT coalesce(sum(sawn_m3),0) FROM sw_batches WHERE company_id = ${companyId}) - (SELECT coalesce(sum(m3),0) FROM sw_sales WHERE company_id = ${companyId} AND product = 'sawn'))::float8 AS sawn`;
  return { logs: Math.round(s.logs * 100) / 100, sawn: Math.round(s.sawn * 100) / 100 };
}

export async function overview(companyId: number) {
  const t = today();
  const [deliveries, batches, sales, st] = await Promise.all([
    sql<{ id: number; seller: string; registered: boolean; delivered_on: string; measured_on: string | null; m3: number | null; net: number | null; vat: number | null }[]>`SELECT id, seller, registered, to_char(delivered_on,'YYYY-MM-DD') AS delivered_on,
      to_char(measured_on,'YYYY-MM-DD') AS measured_on, m3::float8 AS m3, net::float8 AS net, vat::float8 AS vat FROM sw_deliveries WHERE company_id = ${companyId} AND (measured_on IS NULL OR delivered_on >= ${addDays(t, -90)})
      ORDER BY (measured_on IS NULL) DESC, delivered_on DESC, id DESC LIMIT 100`,
    sql<{ id: number; day: string; logs_m3: number; sawn_m3: number }[]>`SELECT id, to_char(day,'YYYY-MM-DD') AS day, logs_m3::float8 AS logs_m3, sawn_m3::float8 AS sawn_m3 FROM sw_batches WHERE company_id = ${companyId} ORDER BY day DESC, id DESC LIMIT 30`,
    sql<{ id: number; product: Product; buyer: string; m3: number; net: number; day: string }[]>`SELECT id, product, buyer, m3::float8 AS m3, net::float8 AS net, to_char(day,'YYYY-MM-DD') AS day FROM sw_sales WHERE company_id = ${companyId} ORDER BY day DESC, id DESC LIMIT 30`,
    stock(sql, companyId),
  ]);
  return { stock: st, sales, batches: batches.map((b) => ({ ...b, yield: yieldPct(b.logs_m3, b.sawn_m3) })),
    deliveries: deliveries.map((d) => ({ ...d, late: !d.measured_on && d.delivered_on < addDays(t, -MEASURE_DAYS) })) };
}

export async function deliver(actor: Actor, input: Record<string, unknown>) {
  const seller = str(input, 'seller', { required: true, label: 'Säljare', max: 200 }); const registered = str(input, 'registered') === 'on'; const d = past(input, 'delivered_on', 'Leveransdag');
  const [r] = await sql<{ id: number }[]>`INSERT INTO sw_deliveries (company_id, seller, registered, delivered_on) VALUES (${actor.companyId}, ${seller}, ${registered}, ${d}) RETURNING id`;
  await auditBy(sql, actor, 'deliver', 'sw_delivery', r.id, { registered });
  return r.id;
}

/** Inmätning: volym och pris ger avräkningen till skogsägaren */
export async function measure(actor: Actor, id: number, input: Record<string, unknown>) {
  const m3 = parseM3(str(input, 'm3')); if (m3 == null) throw new ValidationError('Ange inmätt volym i m³fub');
  const price = amt(input, 'price', 'priset per m³fub exklusive moms'); const d = past(input, 'date', 'Inmätningsdag'); const bank = bankOf(input);
  return sql.begin(async (tx) => {
    const [dl] = await tx<{ seller: string; registered: boolean; delivered_on: string; measured_on: string | null }[]>`SELECT seller, registered, to_char(delivered_on,'YYYY-MM-DD') AS delivered_on, to_char(measured_on,'YYYY-MM-DD') AS measured_on
      FROM sw_deliveries WHERE id = ${id} AND company_id = ${actor.companyId} FOR UPDATE`;
    if (!dl) throw new NotFoundError('Leveransen');
    if (dl.measured_on) throw new ConflictError('Leveransen är redan inmätt');
    if (d < dl.delivered_on) throw new ValidationError('Inmätning före leveransen');
    const net = amountOf(m3, price); const r = timberLines(net, dl.registered, bank);
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `Timmer ${m3s(m3)} m³fub från ${dl.seller}${dl.registered ? '' : ' (ej momsregistrerad)'}`, lines: fromSigned(r.lines), sourceType: 'sawmill_timber', sourceId: id });
    await tx`UPDATE sw_deliveries SET measured_on = ${d}, m3 = ${m3}, price = ${price}, net = ${net}, vat = ${r.vat}, voucher_id = ${v.id} WHERE id = ${id}`;
    await auditBy(tx, actor, 'measure', 'sw_delivery', id, { m3, net });
    return { net, vat: r.vat };
  });
}

export async function batch(actor: Actor, input: Record<string, unknown>) {
  const logs = parseM3(str(input, 'logs_m3')), sawn = parseM3(str(input, 'sawn_m3')); if (logs == null || sawn == null) throw new ValidationError('Ange timmervolym och sågad volym');
  if (sawn > logs) throw new ValidationError('Sågad volym kan inte vara större än timmervolymen');
  const d = past(input, 'day', 'Datum');
  return sql.begin(async (tx) => {
    await tx`SELECT pg_advisory_xact_lock(hashtext(${'sw_stock:' + actor.companyId}))`;
    const s = await stock(tx, actor.companyId);
    if (logs > s.logs + 1e-9) throw new ValidationError(`Det finns bara ${m3s(s.logs)} m³fub inmätt timmer i lager`);
    const [r] = await tx<{ id: number }[]>`INSERT INTO sw_batches (company_id, day, logs_m3, sawn_m3) VALUES (${actor.companyId}, ${d}, ${logs}, ${sawn}) RETURNING id`;
    await auditBy(tx, actor, 'batch', 'sw_batch', r.id, { logs, sawn });
    return yieldPct(logs, sawn);
  });
}

export async function sell(actor: Actor, input: Record<string, unknown>) {
  const product = str(input, 'product') as Product; if (!(product in PRODUCTS)) throw new ValidationError('Välj produkt');
  const buyer = str(input, 'buyer', { required: true, label: 'Köpare', max: 200 }); const m3 = parseM3(str(input, 'm3')); if (m3 == null) throw new ValidationError('Ange volym');
  const net = amt(input, 'net', 'beloppet exklusive moms'); const d = past(input, 'day', 'Fakturadatum');
  return sql.begin(async (tx) => {
    await tx`SELECT pg_advisory_xact_lock(hashtext(${'sw_stock:' + actor.companyId}))`;
    if (product === 'sawn') { const s = await stock(tx, actor.companyId); if (m3 > s.sawn + 1e-9) throw new ValidationError(`Det finns bara ${m3s(s.sawn)} m³ sågade trävaror i lager`); }
    const r = saleLines(product, net);
    const [ins] = await tx<{ id: number }[]>`INSERT INTO sw_sales (company_id, product, buyer, m3, net, day) VALUES (${actor.companyId}, ${product}, ${buyer}, ${m3}, ${net}, ${d}) RETURNING id`;
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `${PRODUCTS[product]} ${m3s(m3)} m³ till ${buyer}`, lines: fromSigned(r.lines), sourceType: 'sawmill_sale', sourceId: ins.id });
    await tx`UPDATE sw_sales SET voucher_id = ${v.id} WHERE id = ${ins.id}`;
    await auditBy(tx, actor, 'sell', 'sw_sale', ins.id, { product, net });
    return r.gross;
  });
}

/** Att göra: leveranser som inte är inmätta inom två veckor */
export async function todoCount(companyId: number) {
  const [r] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM sw_deliveries WHERE company_id = ${companyId} AND measured_on IS NULL AND delivered_on < ${addDays(today(), -MEASURE_DAYS)}`;
  return r.n;
}
