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
import { monthEndOf } from '@/lib/garden';
import { ACCOUNTS, CHANNELS, type Channel, bottleLines, cogsOf, costLines, lossPct, lpa, parseAbv, parseLiters, prevMonth, saleLines, spiritTax, taxLines } from '@/lib/distillery';

const NAMES: Record<number, string> = { [ACCOUNTS.sales]: 'Försäljning spritdrycker, 25 % moms', [ACCOUNTS.export]: 'Export spritdrycker utanför EU', [ACCOUNTS.wip]: 'Pågående tillverkning sprit', [ACCOUNTS.finished]: 'Lager buteljerad sprit',
  [ACCOUNTS.cogs]: 'Kostnad såld sprit', [ACCOUNTS.tax]: 'Alkoholskatt spritdrycker', [ACCOUNTS.taxLiability]: 'Särskilda punktskatter', [ACCOUNTS.vat25]: 'Utgående moms 25 %', [ACCOUNTS.inVat]: 'Ingående moms', [ACCOUNTS.receivable]: 'Kundfordringar' };
const ensure = async (tx: Tx, companyId: number, lines: { account: number }[]) => { for (const l of lines) if (NAMES[l.account]) await tx`INSERT INTO accounts (company_id, number, name) VALUES (${companyId}, ${l.account}, ${NAMES[l.account]}) ON CONFLICT DO NOTHING`; };
const bankOf = (input: Record<string, unknown>) => { const b = int(input, 'bank_account', 'Bankkonto'); if (b < 1900 || b > 1999) throw new ValidationError('Välj ett bankkonto (19xx)'); return b; };
const amt = (input: Record<string, unknown>, k: string, label: string, required = true) => { const s = str(input, k); if (!s) { if (required) throw new ValidationError(`Ange ${label}`); return 0; } const a = parseAmount(s); if (a == null || a < 0 || (required && a === 0)) throw new ValidationError(`Ogiltigt belopp: ${label}`); return a; };
const past = (input: Record<string, unknown>, k: string, label: string) => { const d = date(input, k, label); if (d > today()) throw new ValidationError('Datum framåt i tiden'); return d; };
const lit = (n: number) => String(Math.round(n * 100) / 100).replace('.', ',');
const ym = (d: string) => d.slice(0, 7);
type Batch = { id: number; name: string; kind: string; started_on: string; cost: number; cask_liters: number | null; cask_abv: number | null; first_lpa: number | null; bottled_on: string | null; liters: number | null; abv: number | null; sold: number; cogs: number };
const COLS = sql`id, name, kind, to_char(started_on,'YYYY-MM-DD') AS started_on, cost::float8 AS cost, cask_liters::float8 AS cask_liters, cask_abv, first_lpa::float8 AS first_lpa, to_char(bottled_on,'YYYY-MM-DD') AS bottled_on,
  liters::float8 AS liters, abv, sold::float8 AS sold, cogs::float8 AS cogs`;
const batchFor = async (tx: Tx, companyId: number, id: number) => { const [b] = await tx<Batch[]>`SELECT ${COLS} FROM dy_batches WHERE id = ${id} AND company_id = ${companyId} FOR UPDATE`; if (!b) throw new NotFoundError('Tillverkningen finns inte'); return b; };
const litersOf = (input: Record<string, unknown>) => { const l = parseLiters(str(input, 'liters')); if (!l) throw new ValidationError('Ange liter'); return l; };
const abvOf = (input: Record<string, unknown>) => { const a = parseAbv(str(input, 'abv')); if (!a) throw new ValidationError('Ange alkoholhalten i procent'); return a; };
async function untaxedMonths(companyId: number) {
  const rows = await sql<{ month: string }[]>`SELECT DISTINCT to_char(s.day,'YYYY-MM') AS month FROM dy_sales s WHERE s.company_id = ${companyId} AND s.channel <> 'export' AND s.day < date_trunc('month', ${today()}::date)
    AND NOT EXISTS (SELECT 1 FROM dy_taxes x WHERE x.company_id = s.company_id AND x.month = to_char(s.day,'YYYY-MM')) ORDER BY month`;
  return rows.map((r) => r.month);
}

export async function overview(companyId: number) {
  const [batches, gaugings, sales, taxes, untaxed] = await Promise.all([
    sql<Batch[]>`SELECT ${COLS} FROM dy_batches WHERE company_id = ${companyId} ORDER BY (bottled_on IS NULL) DESC, started_on DESC LIMIT 100`,
    sql<{ batch_id: number; day: string; liters: number; abv: number; lpa: number }[]>`SELECT DISTINCT ON (batch_id) batch_id, to_char(day,'YYYY-MM-DD') AS day, liters::float8 AS liters, abv, lpa::float8 AS lpa FROM dy_gaugings
      WHERE company_id = ${companyId} ORDER BY batch_id, day DESC, id DESC`,
    sql<{ id: number; batch: string; channel: Channel; buyer: string; liters: number; lpa: number; net: number; day: string }[]>`SELECT s.id, b.name AS batch, s.channel, s.buyer, s.liters::float8 AS liters, s.lpa::float8 AS lpa, s.net::float8 AS net, to_char(s.day,'YYYY-MM-DD') AS day
      FROM dy_sales s JOIN dy_batches b ON b.id = s.batch_id WHERE s.company_id = ${companyId} ORDER BY s.day DESC, s.id DESC LIMIT 50`,
    sql<{ month: string; lpa: number; tax: number }[]>`SELECT month, lpa::float8 AS lpa, tax::float8 AS tax FROM dy_taxes WHERE company_id = ${companyId} ORDER BY month DESC LIMIT 24`,
    untaxedMonths(companyId),
  ]);
  const g = new Map(gaugings.map((x) => [x.batch_id, x]));
  return { sales, taxes, untaxed, batches: batches.map((b) => { const last = g.get(b.id);
    return { ...b, lastGauge: last ?? null, loss: b.first_lpa && last ? lossPct(b.first_lpa, last.lpa) : 0, left: b.liters == null ? null : Math.round((b.liters - b.sold) * 10) / 10 }; }) };
}

export async function start(actor: Actor, input: Record<string, unknown>) {
  const name = str(input, 'name', { required: true, label: 'Namn', max: 100 }); const kind = str(input, 'kind', { label: 'Sort', max: 100 }); const d = past(input, 'started_on', 'Startad');
  const [ins] = await sql<{ id: number }[]>`INSERT INTO dy_batches (company_id, name, kind, started_on) VALUES (${actor.companyId}, ${name}, ${kind}, ${d}) ON CONFLICT (company_id, name) DO NOTHING RETURNING id`;
  if (!ins) throw new ConflictError(`Det finns redan en tillverkning som heter ${name}`);
  await auditBy(sql, actor, 'start', 'dy_batch', ins.id, {});
  return name;
}

export async function addCost(actor: Actor, id: number, input: Record<string, unknown>) {
  const gross = amt(input, 'gross', 'beloppet inklusive moms'); const rate = int(input, 'rate', 'Momssats'); if (![0, 6, 12, 25].includes(rate)) throw new ValidationError('Ogiltig momssats');
  const what = str(input, 'what', { required: true, label: 'Vad', max: 200 }); const d = past(input, 'day', 'Datum'); const bank = bankOf(input);
  return sql.begin(async (tx) => {
    const b = await batchFor(tx, actor.companyId, id); if (b.bottled_on) throw new ConflictError('Tillverkningen är redan buteljerad');
    const c = costLines(gross, rate, bank); await ensure(tx, actor.companyId, c.lines);
    await createVoucher(tx, { actor, date: d, description: `${what} till ${b.name}`, lines: fromSigned(c.lines), sourceType: 'distillery_cost', sourceId: id });
    await tx`UPDATE dy_batches SET cost = cost + ${gross - c.vat} WHERE id = ${id}`;
    await auditBy(tx, actor, 'cost', 'dy_batch', id, { net: gross - c.vat });
    return gross - c.vat;
  });
}

/** Mätning av fatet: första mätningen är fyllningen; senare mätningar visar avdunstningen */
export async function gauge(actor: Actor, id: number, input: Record<string, unknown>) {
  const liters = litersOf(input); const abv = abvOf(input); const d = past(input, 'day', 'Mätdag'); const pure = lpa(liters, abv);
  return sql.begin(async (tx) => {
    const b = await batchFor(tx, actor.companyId, id); if (b.bottled_on) throw new ConflictError('Tillverkningen är redan buteljerad'); if (d < b.started_on) throw new ValidationError('Mätning före start');
    const [prev] = await tx<{ day: string }[]>`SELECT to_char(day,'YYYY-MM-DD') AS day FROM dy_gaugings WHERE batch_id = ${id} ORDER BY day DESC LIMIT 1`;
    if (prev && d < prev.day) throw new ValidationError(`Senaste mätningen är ${prev.day}`);
    await tx`INSERT INTO dy_gaugings (company_id, batch_id, day, liters, abv, lpa) VALUES (${actor.companyId}, ${id}, ${d}, ${liters}, ${abv}, ${pure})`;
    if (b.first_lpa == null) await tx`UPDATE dy_batches SET cask_liters = ${liters}, cask_abv = ${abv}, first_lpa = ${pure} WHERE id = ${id}`;
    await auditBy(tx, actor, 'gauge', 'dy_batch', id, { liters, abv });
    return { pure, loss: b.first_lpa ? lossPct(b.first_lpa, pure) : 0 };
  });
}

export async function bottle(actor: Actor, id: number, input: Record<string, unknown>) {
  const liters = litersOf(input); const abv = abvOf(input); const d = past(input, 'day', 'Buteljerad');
  return sql.begin(async (tx) => {
    const b = await batchFor(tx, actor.companyId, id); if (b.bottled_on) throw new ConflictError('Tillverkningen är redan buteljerad'); if (d < b.started_on) throw new ValidationError('Buteljering före start');
    const l = bottleLines(b.cost);
    if (l.length) { await ensure(tx, actor.companyId, l); await createVoucher(tx, { actor, date: d, description: `Buteljering ${b.name}: ${lit(liters)} l à ${lit(abv / 10)} %`, lines: fromSigned(l), sourceType: 'distillery_bottle', sourceId: id }); }
    await tx`UPDATE dy_batches SET liters = ${liters}, abv = ${abv}, bottled_on = ${d} WHERE id = ${id}`;
    await auditBy(tx, actor, 'bottle', 'dy_batch', id, { liters, abv, cost: b.cost });
    return lpa(liters, abv);
  });
}

export async function sell(actor: Actor, input: Record<string, unknown>) {
  const batchId = int(input, 'batch_id', 'Tillverkning'); const channel = str(input, 'channel') as Channel; if (!(channel in CHANNELS)) throw new ValidationError('Välj försäljningskanal');
  const buyer = str(input, 'buyer', { required: true, label: 'Köpare', max: 200 }); const liters = litersOf(input); const net = amt(input, 'net', 'beloppet exklusive moms'); const d = past(input, 'day', 'Datum');
  return sql.begin(async (tx) => {
    await tx`SELECT pg_advisory_xact_lock(hashtext(${'distillery_tax:' + actor.companyId}))`;
    const b = await batchFor(tx, actor.companyId, batchId); if (!b.bottled_on || b.liters == null || !b.abv) throw new ConflictError('Tillverkningen är inte buteljerad');
    if (d < b.bottled_on) throw new ValidationError('Försäljning före buteljering');
    const left = Math.round((b.liters - b.sold) * 10) / 10; if (liters > left + 1e-9) throw new ConflictError(`Det finns bara ${lit(left)} liter kvar av ${b.name}`);
    if (channel !== 'export') { const [locked] = await tx<{ n: number }[]>`SELECT count(*)::int AS n FROM dy_taxes WHERE company_id = ${actor.companyId} AND month >= ${ym(d)}`;
      if (locked.n) throw new ConflictError(`Alkoholskatten för ${ym(d)} eller senare är redan deklarerad`); }
    const cogs = cogsOf({ cost: b.cost, produced: b.liters, sold: b.sold, cogsSoFar: b.cogs, liters }); const pure = lpa(liters, b.abv);
    const s = saleLines(channel, net, cogs);
    const [ins] = await tx<{ id: number }[]>`INSERT INTO dy_sales (company_id, batch_id, channel, buyer, liters, lpa, net, cogs, day) VALUES (${actor.companyId}, ${batchId}, ${channel}, ${buyer}, ${liters}, ${pure}, ${net}, ${cogs}, ${d}) RETURNING id`;
    await ensure(tx, actor.companyId, s.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `${b.name} ${lit(liters)} l (${lit(pure)} l ren alkohol): ${buyer} – ${CHANNELS[channel].toLowerCase()}`, lines: fromSigned(s.lines), sourceType: 'distillery_sale', sourceId: ins.id });
    await tx`UPDATE dy_sales SET voucher_id = ${v.id} WHERE id = ${ins.id}`;
    await tx`UPDATE dy_batches SET sold = sold + ${liters}, cogs = cogs + ${cogs} WHERE id = ${batchId}`;
    await auditBy(tx, actor, 'sell', 'dy_sale', ins.id, { liters, net, channel });
    return { vat: s.vat, pure };
  });
}

/** Alkoholskatt för en avslutad månad: liter ren alkohol som sålts i Sverige × satsen */
export async function declare(actor: Actor, input: Record<string, unknown>) {
  const month = str(input, 'month', { required: true, label: 'Månad', max: 7 }); if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new ValidationError('Ange månaden som ÅÅÅÅ-MM');
  if (month >= ym(today())) throw new ValidationError('Månaden är inte avslutad'); const rate = amt(input, 'rate', 'skattesatsen per liter ren alkohol');
  return sql.begin(async (tx) => {
    await tx`SELECT pg_advisory_xact_lock(hashtext(${'distillery_tax:' + actor.companyId}))`;
    const [r] = await tx<{ p: number }[]>`SELECT coalesce(sum(lpa),0)::float8 AS p FROM dy_sales WHERE company_id = ${actor.companyId} AND channel <> 'export' AND to_char(day,'YYYY-MM') = ${month}`;
    const pure = Math.round(r.p * 100) / 100; const tax = spiritTax(pure, rate); if (pure > 0 && tax === 0) throw new ValidationError('Skattesatsen ger ingen skatt – kontrollera satsen per liter ren alkohol');
    const [ins] = await tx<{ id: number }[]>`INSERT INTO dy_taxes (company_id, month, lpa, tax) VALUES (${actor.companyId}, ${month}, ${pure}, ${tax}) ON CONFLICT (company_id, month) DO NOTHING RETURNING id`;
    if (!ins) throw new ConflictError(`Alkoholskatten för ${month} är redan deklarerad`);
    const l = taxLines(tax);
    if (l.length) { await ensure(tx, actor.companyId, l);
      const v = await createVoucher(tx, { actor, date: monthEndOf(month), description: `Alkoholskatt spritdrycker ${month}: ${lit(pure)} l ren alkohol`, lines: fromSigned(l), sourceType: 'distillery_tax', sourceId: ins.id });
      await tx`UPDATE dy_taxes SET voucher_id = ${v.id} WHERE id = ${ins.id}`; }
    await auditBy(tx, actor, 'declare', 'dy_tax', ins.id, { month, tax });
    return { month, tax };
  });
}

export async function todoCount(companyId: number) { return (await untaxedMonths(companyId)).length; }
