import 'server-only';
import { sql, type Tx } from '@/lib/db';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors';
import { auditBy } from '@/lib/server/audit';
import { createVoucher } from '@/lib/server/ledger';
import { fromSigned } from '@/lib/ledger-lines';
import { parseAmount } from '@/lib/money';
import { addDays, today } from '@/lib/format';
import type { Actor } from './actor';
import { date, int, optInt, str } from './input';
import { normalizePersonalNumber } from '@/lib/validate';
import { maskPnr } from '@/lib/cleaning';
import { lockBuyer, reductionUsed, rutRemaining } from './reduction-usage';
import { ACCOUNTS, costLines, deliveryLines, depositLines, lotCost, plantingLines, rutFor, svinnPct, wasteLines } from '@/lib/nursery';

const NAMES: Record<number, string> = { [ACCOUNTS.plants]: 'Försäljning plantor, 25 % moms', [ACCOUNTS.planting]: 'Planteringstjänster, 25 % moms', [ACCOUNTS.wip]: 'Pågående odling', [ACCOUNTS.waste]: 'Svinn odling',
  [ACCOUNTS.cogs]: 'Kostnad sålda plantor', [ACCOUNTS.deposit]: 'Förskott förbeställningar', [ACCOUNTS.rut]: 'Kundfordringar – delad faktura (ROT/RUT)', [ACCOUNTS.vat25]: 'Utgående moms 25 %', [ACCOUNTS.inVat]: 'Ingående moms', [ACCOUNTS.receivable]: 'Kundfordringar' };
const ensure = async (tx: Tx, companyId: number, lines: { account: number }[]) => { for (const l of lines) if (NAMES[l.account]) await tx`INSERT INTO accounts (company_id, number, name) VALUES (${companyId}, ${l.account}, ${NAMES[l.account]}) ON CONFLICT DO NOTHING`; };
const bankOf = (input: Record<string, unknown>) => { const b = int(input, 'bank_account', 'Bankkonto'); if (b < 1900 || b > 1999) throw new ValidationError('Välj ett bankkonto (19xx)'); return b; };
const amt = (input: Record<string, unknown>, k: string, label: string, required = true) => { const s = str(input, k); if (!s) { if (required) throw new ValidationError(`Ange ${label}`); return 0; } const a = parseAmount(s); if (a == null || a < 0 || (required && a === 0)) throw new ValidationError(`Ogiltigt belopp: ${label}`); return a; };
const past = (input: Record<string, unknown>, k: string, label: string) => { const d = date(input, k, label); if (d > today()) throw new ValidationError('Datum framåt i tiden'); return d; };
const qtyOf = (input: Record<string, unknown>, k: string, label: string) => { const q = int(input, k, label); if (q <= 0 || q > 10000000) throw new ValidationError(`Ange ${label.toLowerCase()}`); return q; };
type Lot = { id: number; name: string; started_on: string; qty: number; left_qty: number; wasted: number; value: number };
const lotFor = async (tx: Tx, companyId: number, id: number) => {
  const [l] = await tx<Lot[]>`SELECT id, name, to_char(started_on,'YYYY-MM-DD') AS started_on, qty, left_qty, wasted, value::float8 AS value FROM np_lots WHERE id = ${id} AND company_id = ${companyId} FOR UPDATE`;
  if (!l) throw new NotFoundError('Partiet finns inte'); return l;
};
const reserved = async (tx: Tx, lotId: number) => (await tx<{ n: number }[]>`SELECT coalesce(sum(qty),0)::int AS n FROM np_orders WHERE lot_id = ${lotId} AND delivered_on IS NULL`)[0].n;

export async function overview(companyId: number) {
  const t = today();
  const [lots, orders, plantings] = await Promise.all([
    sql<(Lot & { reserved: number })[]>`SELECT l.id, l.name, to_char(l.started_on,'YYYY-MM-DD') AS started_on, l.qty, l.left_qty, l.wasted, l.value::float8 AS value,
      (SELECT coalesce(sum(o.qty),0)::int FROM np_orders o WHERE o.lot_id = l.id AND o.delivered_on IS NULL) AS reserved FROM np_lots l WHERE l.company_id = ${companyId} ORDER BY (l.left_qty > 0) DESC, l.started_on DESC LIMIT 100`,
    sql<{ id: number; lot: string; customer: string; qty: number; gross: number; deposit: number; deliver_on: string; delivered_on: string | null }[]>`SELECT o.id, l.name AS lot, o.customer, o.qty, o.gross::float8 AS gross, o.deposit::float8 AS deposit,
      to_char(o.deliver_on,'YYYY-MM-DD') AS deliver_on, to_char(o.delivered_on,'YYYY-MM-DD') AS delivered_on FROM np_orders o JOIN np_lots l ON l.id = o.lot_id
      WHERE o.company_id = ${companyId} AND (o.delivered_on IS NULL OR o.delivered_on >= ${addDays(t, -60)}) ORDER BY (o.delivered_on IS NULL) DESC, o.deliver_on, o.id LIMIT 100`,
    sql<{ id: number; customer: string; pnr: string | null; labour: number; plants: number; rut: number; day: string }[]>`SELECT id, customer, pnr, labour::float8 AS labour, plants::float8 AS plants, rut::float8 AS rut, to_char(day,'YYYY-MM-DD') AS day
      FROM np_plantings WHERE company_id = ${companyId} ORDER BY day DESC, id DESC LIMIT 50`,
  ]);
  return { lots: lots.map((l) => ({ ...l, svinn: svinnPct(l.wasted, l.qty), perPlant: l.left_qty ? Math.round(l.value / l.left_qty) : 0 })),
    orders: orders.map((o) => ({ ...o, late: !o.delivered_on && o.deliver_on < t })), plantings: plantings.map((p) => ({ ...p, pnr: p.pnr ? maskPnr(p.pnr) : null })) };
}

export async function startLot(actor: Actor, input: Record<string, unknown>) {
  const name = str(input, 'name', { required: true, label: 'Parti', max: 100 }); const qty = qtyOf(input, 'qty', 'Antal plantor'); const d = past(input, 'started_on', 'Sått eller planterat');
  const [ins] = await sql<{ id: number }[]>`INSERT INTO np_lots (company_id, name, started_on, qty, left_qty) VALUES (${actor.companyId}, ${name}, ${d}, ${qty}, ${qty}) ON CONFLICT (company_id, name) DO NOTHING RETURNING id`;
  if (!ins) throw new ConflictError(`Det finns redan ett parti som heter ${name}`);
  await auditBy(sql, actor, 'start', 'np_lot', ins.id, { qty });
  return name;
}

export async function addCost(actor: Actor, id: number, input: Record<string, unknown>) {
  const gross = amt(input, 'gross', 'beloppet inklusive moms'); const rate = int(input, 'rate', 'Momssats'); if (![0, 6, 12, 25].includes(rate)) throw new ValidationError('Ogiltig momssats');
  const what = str(input, 'what', { required: true, label: 'Vad', max: 200 }); const d = past(input, 'day', 'Datum'); const bank = bankOf(input);
  return sql.begin(async (tx) => {
    const l = await lotFor(tx, actor.companyId, id); if (l.left_qty <= 0) throw new ConflictError('Partiet är slut');
    const c = costLines(gross, rate, bank); await ensure(tx, actor.companyId, c.lines);
    await createVoucher(tx, { actor, date: d, description: `${what} till ${l.name}`, lines: fromSigned(c.lines), sourceType: 'nursery_cost', sourceId: id });
    await tx`UPDATE np_lots SET value = value + ${gross - c.vat} WHERE id = ${id}`;
    await auditBy(tx, actor, 'cost', 'np_lot', id, { net: gross - c.vat });
    return gross - c.vat;
  });
}

/** Svinn: plantorna skrivs av med partiets genomsnittliga kostnad */
export async function waste(actor: Actor, id: number, input: Record<string, unknown>) {
  const qty = qtyOf(input, 'qty', 'Antal'); const reason = str(input, 'reason', { required: true, label: 'Orsak', max: 200 }); const d = past(input, 'day', 'Datum');
  return sql.begin(async (tx) => {
    const l = await lotFor(tx, actor.companyId, id); const free = l.left_qty - await reserved(tx, id);
    if (qty > free) throw new ConflictError(`Bara ${free} plantor i partiet är inte förbeställda`);
    const cost = lotCost(l.value, l.left_qty, qty); const lines = wasteLines(cost);
    if (lines.length) { await ensure(tx, actor.companyId, lines); await createVoucher(tx, { actor, date: d, description: `Svinn ${qty} plantor ${l.name}: ${reason}`, lines: fromSigned(lines), sourceType: 'nursery_waste', sourceId: id }); }
    await tx`UPDATE np_lots SET left_qty = left_qty - ${qty}, wasted = wasted + ${qty}, value = value - ${cost} WHERE id = ${id}`;
    await auditBy(tx, actor, 'waste', 'np_lot', id, { qty, cost });
    return cost;
  });
}

/** Förbeställning: plantorna reserveras i partiet och förskottet bokas som skuld */
export async function order(actor: Actor, input: Record<string, unknown>) {
  const lotId = int(input, 'lot_id', 'Parti'); const customer = str(input, 'customer', { required: true, label: 'Kund', max: 200 }); const qty = qtyOf(input, 'qty', 'Antal');
  const gross = amt(input, 'gross', 'priset inklusive moms'); const deposit = amt(input, 'deposit', 'förskottet', false); if (deposit > gross) throw new ValidationError('Förskottet är större än priset');
  const ordered = past(input, 'ordered_on', 'Beställd'); const deliver = date(input, 'deliver_on', 'Leverans'); if (deliver < ordered) throw new ValidationError('Leverans före beställning');
  const bank = deposit ? bankOf(input) : 1930;
  return sql.begin(async (tx) => {
    const l = await lotFor(tx, actor.companyId, lotId); const free = l.left_qty - await reserved(tx, lotId);
    if (qty > free) throw new ConflictError(`Bara ${free} plantor i ${l.name} är lediga`);
    const [ins] = await tx<{ id: number }[]>`INSERT INTO np_orders (company_id, lot_id, customer, qty, gross, deposit, ordered_on, deliver_on) VALUES (${actor.companyId}, ${lotId}, ${customer}, ${qty}, ${gross}, ${deposit}, ${ordered}, ${deliver}) RETURNING id`;
    if (deposit) { const dl = depositLines(deposit, bank); await ensure(tx, actor.companyId, dl);
      await createVoucher(tx, { actor, date: ordered, description: `Förskott förbeställning ${qty} st ${l.name}: ${customer}`, lines: fromSigned(dl), sourceType: 'nursery_deposit', sourceId: ins.id }); }
    await auditBy(tx, actor, 'order', 'np_order', ins.id, { qty, gross, deposit });
    return l.name;
  });
}

export async function deliver(actor: Actor, id: number, input: Record<string, unknown>) {
  const d = past(input, 'date', 'Levererad');
  return sql.begin(async (tx) => {
    const [o] = await tx<{ lot_id: number; customer: string; qty: number; gross: number; deposit: number; ordered_on: string; delivered_on: string | null }[]>`SELECT lot_id, customer, qty, gross::float8 AS gross, deposit::float8 AS deposit,
      to_char(ordered_on,'YYYY-MM-DD') AS ordered_on, to_char(delivered_on,'YYYY-MM-DD') AS delivered_on FROM np_orders WHERE id = ${id} AND company_id = ${actor.companyId} FOR UPDATE`;
    if (!o) throw new NotFoundError('Beställningen finns inte'); if (o.delivered_on) throw new ConflictError('Beställningen är redan levererad'); if (d < o.ordered_on) throw new ValidationError('Leverans före beställning');
    const l = await lotFor(tx, actor.companyId, o.lot_id); if (o.qty > l.left_qty) throw new ConflictError(`Det finns bara ${l.left_qty} plantor kvar i ${l.name}`);
    const cogs = lotCost(l.value, l.left_qty, o.qty); const r = deliveryLines(o.gross, o.deposit, cogs); await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `Leverans ${o.qty} st ${l.name}: ${o.customer}`, lines: fromSigned(r.lines), sourceType: 'nursery_delivery', sourceId: id });
    await tx`UPDATE np_orders SET delivered_on = ${d}, voucher_id = ${v.id} WHERE id = ${id}`;
    await tx`UPDATE np_lots SET left_qty = left_qty - ${o.qty}, value = value - ${cogs} WHERE id = ${l.id}`;
    await auditBy(tx, actor, 'deliver', 'np_order', id, { cogs });
    return r.due;
  });
}

/** Plantering hos kund: arbete med RUT för privatperson (personnummer) och plantor ur ett parti */
export async function plant(actor: Actor, input: Record<string, unknown>) {
  const customer = str(input, 'customer', { required: true, label: 'Kund', max: 200 }); const raw = str(input, 'pnr', { max: 20 });
  const pnr = raw ? normalizePersonalNumber(raw) : null; if (raw && !pnr) throw new ValidationError('Ogiltigt personnummer');
  const labour = amt(input, 'labour', 'arbetet inklusive moms'); const plants = amt(input, 'plants', 'plantorna inklusive moms', false);
  const lotId = optInt(input, 'lot_id', 'Parti'); const qty = lotId ? qtyOf(input, 'qty', 'Antal plantor') : 0; if (!lotId && plants) throw new ValidationError('Välj partiet plantorna kommer från');
  const d = past(input, 'day', 'Datum');
  return sql.begin(async (tx) => {
    let cogs = 0, lotName = '';
    if (lotId) { const l = await lotFor(tx, actor.companyId, lotId); const free = l.left_qty - await reserved(tx, lotId);
      if (qty > free) throw new ConflictError(`Bara ${free} plantor i ${l.name} är lediga`); cogs = lotCost(l.value, l.left_qty, qty); lotName = l.name;
      await tx`UPDATE np_lots SET left_qty = left_qty - ${qty}, value = value - ${cogs} WHERE id = ${lotId}`; }
    let rut = 0;
    if (pnr) { await lockBuyer(tx, actor.companyId, pnr); rut = rutFor(labour, rutRemaining(await reductionUsed(tx, actor.companyId, pnr, d.slice(0, 4)))); }
    const r = plantingLines({ labour, plants, rut, cogs }); await ensure(tx, actor.companyId, r.lines);
    const [ins] = await tx<{ id: number }[]>`INSERT INTO np_plantings (company_id, lot_id, customer, pnr, qty, labour, plants, rut, day) VALUES (${actor.companyId}, ${lotId}, ${customer}, ${pnr}, ${qty}, ${labour}, ${plants}, ${rut}, ${d}) RETURNING id`;
    const v = await createVoucher(tx, { actor, date: d, description: `Plantering${lotName ? ` ${qty} st ${lotName}` : ''}: ${customer}${rut ? ` (RUT ${maskPnr(pnr!)})` : ''}`, lines: fromSigned(r.lines), sourceType: 'nursery_planting', sourceId: ins.id });
    await tx`UPDATE np_plantings SET voucher_id = ${v.id} WHERE id = ${ins.id}`;
    await auditBy(tx, actor, 'plant', 'np_planting', ins.id, { labour, plants, rut });
    return { rut, customer: r.customer };
  });
}

/** Att göra: förbeställningar som skulle ha levererats */
export async function todoCount(companyId: number) {
  const [r] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM np_orders WHERE company_id = ${companyId} AND delivered_on IS NULL AND deliver_on < ${today()}`;
  return r.n;
}
