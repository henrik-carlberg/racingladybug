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
import { parseKg } from '@/lib/recycling';
import { ACCOUNTS, batchLines, costShare, milkLines, readyOn, saleLines, writeDownLines } from '@/lib/dairy';

const NAMES: Record<number, string> = { [ACCOUNTS.milk]: 'Inköp mjölk', [ACCOUNTS.stock]: 'Lager av färdiga varor (ost)', [ACCOUNTS.stockChange]: 'Förändring av lager av färdiga varor (ost)',
  [ACCOUNTS.sales]: 'Försäljning ost, 12 % moms', [ACCOUNTS.vat12]: 'Utgående moms 12 %', [ACCOUNTS.inVat]: 'Ingående moms', [ACCOUNTS.receivable]: 'Kundfordringar' };
const ensure = async (tx: Tx, companyId: number, lines: { account: number }[]) => { for (const l of lines) if (NAMES[l.account]) await tx`INSERT INTO accounts (company_id, number, name) VALUES (${companyId}, ${l.account}, ${NAMES[l.account]}) ON CONFLICT DO NOTHING`; };
const bankOf = (input: Record<string, unknown>) => { const b = int(input, 'bank_account', 'Bankkonto'); if (b < 1900 || b > 1999) throw new ValidationError('Välj ett bankkonto (19xx)'); return b; };
const amt = (input: Record<string, unknown>, k: string, label: string, required = true) => { const s = str(input, k); if (!s) { if (required) throw new ValidationError(`Ange ${label}`); return 0; } const a = parseAmount(s); if (a == null || a < 0 || (required && a === 0)) throw new ValidationError(`Ogiltigt belopp: ${label}`); return a; };
const past = (input: Record<string, unknown>, k: string, label: string) => { const d = date(input, k, label); if (d > today()) throw new ValidationError('Datum framåt i tiden'); return d; };
const kgs = (n: number) => String(Math.round(n * 100) / 100).replace('.', ',');

type B = { id: number; cheese: string; made_on: string; ripen_days: number; kg: number; cost: number; status: 'ripening' | 'approved' | 'rejected'; decided_on: string | null; written_off: number; sold: number; cogs: number };
const B_ = sql`b.id, b.cheese, to_char(b.made_on,'YYYY-MM-DD') AS made_on, b.ripen_days, b.kg::float8 AS kg, b.cost::float8 AS cost, b.status, to_char(b.decided_on,'YYYY-MM-DD') AS decided_on, b.written_off::float8 AS written_off,
  (SELECT coalesce(sum(kg),0) FROM fd_sales s WHERE s.batch_id = b.id)::float8 AS sold, (SELECT coalesce(sum(cogs),0) FROM fd_sales s WHERE s.batch_id = b.id)::float8 AS cogs`;
const getBatch = async (tx: Tx, companyId: number, id: number) => { const [b] = await tx<B[]>`SELECT ${B_} FROM fd_batches b WHERE b.id = ${id} AND b.company_id = ${companyId} FOR UPDATE`; if (!b) throw new NotFoundError('Batchen'); return b; };

export async function overview(companyId: number) {
  const t = today();
  const [milk, batches, sales] = await Promise.all([
    sql<{ id: number; supplier: string; litres: number; net: number; day: string }[]>`SELECT id, supplier, litres::float8 AS litres, net::float8 AS net, to_char(day,'YYYY-MM-DD') AS day FROM fd_milk WHERE company_id = ${companyId} ORDER BY day DESC, id DESC LIMIT 30`,
    sql<B[]>`SELECT ${B_} FROM fd_batches b WHERE b.company_id = ${companyId} ORDER BY (b.status = 'ripening') DESC, b.made_on DESC, b.id DESC LIMIT 100`,
    sql<{ id: number; cheese: string; buyer: string; kg: number; net: number; day: string }[]>`SELECT s.id, b.cheese, s.buyer, s.kg::float8 AS kg, s.net::float8 AS net, to_char(s.day,'YYYY-MM-DD') AS day FROM fd_sales s JOIN fd_batches b ON b.id = s.batch_id WHERE s.company_id = ${companyId} ORDER BY s.day DESC, s.id DESC LIMIT 30`,
  ]);
  return { milk, sales, batches: batches.map((b) => { const ready = readyOn(b.made_on, b.ripen_days);
    return { ...b, ready, left: Math.round((b.kg - b.sold) * 100) / 100, value: b.cost - b.cogs - b.written_off, ripe: b.status === 'ripening' && ready <= t }; }) };
}

export async function buyMilk(actor: Actor, input: Record<string, unknown>) {
  const supplier = str(input, 'supplier', { required: true, label: 'Leverantör', max: 200 });
  const litres = parseKg(str(input, 'litres')); if (litres == null) throw new ValidationError('Ange antal liter');
  const net = amt(input, 'net', 'beloppet exklusive moms'); const d = past(input, 'day', 'Inköpsdatum'); const bank = bankOf(input);
  return sql.begin(async (tx) => {
    const r = milkLines(net, bank);
    const [ins] = await tx<{ id: number }[]>`INSERT INTO fd_milk (company_id, supplier, litres, net, day) VALUES (${actor.companyId}, ${supplier}, ${litres}, ${net}, ${d}) RETURNING id`;
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `Mjölk ${kgs(litres)} liter: ${supplier}`, lines: fromSigned(r.lines), sourceType: 'dairy_milk', sourceId: ins.id });
    await tx`UPDATE fd_milk SET voucher_id = ${v.id} WHERE id = ${ins.id}`;
    await auditBy(tx, actor, 'create', 'fd_milk', ins.id, { litres, net });
    return r.vat;
  });
}

/** Ystning: batchen läggs i lager till tillverkningskostnaden */
export async function addBatch(actor: Actor, input: Record<string, unknown>) {
  const cheese = str(input, 'cheese', { required: true, label: 'Ost', max: 200 }); const made = past(input, 'made_on', 'Ystdatum');
  const days = int(input, 'ripen_days', 'Lagringstid'); if (days < 0 || days > 1500) throw new ValidationError('Lagringstiden ska vara 0–1500 dagar');
  const kg = parseKg(str(input, 'kg')); if (kg == null) throw new ValidationError('Ange vikten i kilo');
  const cost = amt(input, 'cost', 'tillverkningskostnaden');
  return sql.begin(async (tx) => {
    const lines = batchLines(cost);
    const [ins] = await tx<{ id: number }[]>`INSERT INTO fd_batches (company_id, cheese, made_on, ripen_days, kg, cost) VALUES (${actor.companyId}, ${cheese}, ${made}, ${days}, ${kg}, ${cost}) RETURNING id`;
    await ensure(tx, actor.companyId, lines);
    const v = await createVoucher(tx, { actor, date: made, description: `Ystning ${cheese} ${kgs(kg)} kg`, lines: fromSigned(lines), sourceType: 'dairy_batch', sourceId: ins.id });
    await tx`UPDATE fd_batches SET voucher_id = ${v.id} WHERE id = ${ins.id}`;
    await auditBy(tx, actor, 'create', 'fd_batch', ins.id, { kg, cost });
    return readyOn(made, days);
  });
}

/** Kvalitetskontroll: godkänn en mogen batch eller kassera den (lagervärdet skrivs ned) */
export async function decide(actor: Actor, id: number, input: Record<string, unknown>) {
  const approve = str(input, 'decision') === 'approve'; const d = past(input, 'date', 'Datum');
  return sql.begin(async (tx) => {
    const b = await getBatch(tx, actor.companyId, id);
    if (b.status !== 'ripening') throw new ConflictError('Batchen är redan bedömd');
    if (approve && readyOn(b.made_on, b.ripen_days) > d) throw new ValidationError(`Osten är inte färdiglagrad förrän ${readyOn(b.made_on, b.ripen_days)}`);
    if (d < b.made_on) throw new ValidationError('Datum före ystningen');
    let off = 0;
    if (!approve) {
      off = b.cost - b.cogs; const lines = writeDownLines(off);
      if (lines.length) { await ensure(tx, actor.companyId, lines); await createVoucher(tx, { actor, date: d, description: `Kasserad ost: ${b.cheese}`, lines: fromSigned(lines), sourceType: 'dairy_writedown', sourceId: id }); }
    }
    await tx`UPDATE fd_batches SET status = ${approve ? 'approved' : 'rejected'}, decided_on = ${d}, written_off = ${off} WHERE id = ${id}`;
    await auditBy(tx, actor, approve ? 'approve' : 'reject', 'fd_batch', id, { written_off: off });
    return { approve, off };
  });
}

export async function sell(actor: Actor, id: number, input: Record<string, unknown>) {
  const buyer = str(input, 'buyer', { required: true, label: 'Köpare', max: 200 });
  const kg = parseKg(str(input, 'kg')); if (kg == null) throw new ValidationError('Ange vikten i kilo');
  const net = amt(input, 'net', 'beloppet exklusive moms'); const d = past(input, 'day', 'Fakturadatum');
  return sql.begin(async (tx) => {
    const b = await getBatch(tx, actor.companyId, id);
    if (b.status !== 'approved') throw new ConflictError('Bara godkända batcher får säljas');
    if (d < (b.decided_on ?? b.made_on)) throw new ValidationError('Fakturadatum före godkännandet');
    const left = Math.round((b.kg - b.sold) * 100) / 100;
    if (kg > left + 1e-9) throw new ConflictError(`Det finns bara ${kgs(left)} kg kvar av batchen`);
    const cogs = costShare(b.cost, b.kg, b.sold, kg);
    const r = saleLines(net, cogs);
    const [ins] = await tx<{ id: number }[]>`INSERT INTO fd_sales (company_id, batch_id, buyer, kg, net, cogs, day) VALUES (${actor.companyId}, ${id}, ${buyer}, ${kg}, ${net}, ${cogs}, ${d}) RETURNING id`;
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `Ost ${b.cheese} ${kgs(kg)} kg: ${buyer}`, lines: fromSigned(r.lines), sourceType: 'dairy_sale', sourceId: ins.id });
    await tx`UPDATE fd_sales SET voucher_id = ${v.id} WHERE id = ${ins.id}`;
    await auditBy(tx, actor, 'create', 'fd_sale', ins.id, { kg, net, cogs });
    return { ...r, cogs };
  });
}

/** Att göra: färdiglagrade batcher som väntar på kvalitetskontroll */
export async function todoCount(companyId: number) {
  const [r] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM fd_batches WHERE company_id = ${companyId} AND status = 'ripening' AND made_on + ripen_days <= ${today()}::date`;
  return r.n;
}
