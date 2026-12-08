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
import { ACCOUNTS, BANDS, CHANNELS, type Channel, bandOf, bottleLines, cogsOf, costLines, parseAbv, parseLiters, saleLines, taxLines, wineTax, yieldPerKg } from '@/lib/winery';

const NAMES: Record<number, string> = { [ACCOUNTS.sales]: 'Försäljning vin och cider, 25 % moms', [ACCOUNTS.wip]: 'Pågående vintillverkning', [ACCOUNTS.finished]: 'Lager buteljerat vin', [ACCOUNTS.cogs]: 'Kostnad sålt vin',
  [ACCOUNTS.tax]: 'Alkoholskatt vin', [ACCOUNTS.taxLiability]: 'Särskilda punktskatter', [ACCOUNTS.vat25]: 'Utgående moms 25 %', [ACCOUNTS.inVat]: 'Ingående moms', [ACCOUNTS.receivable]: 'Kundfordringar' };
const ensure = async (tx: Tx, companyId: number, lines: { account: number }[]) => { for (const l of lines) if (NAMES[l.account]) await tx`INSERT INTO accounts (company_id, number, name) VALUES (${companyId}, ${l.account}, ${NAMES[l.account]}) ON CONFLICT DO NOTHING`; };
const bankOf = (input: Record<string, unknown>) => { const b = int(input, 'bank_account', 'Bankkonto'); if (b < 1900 || b > 1999) throw new ValidationError('Välj ett bankkonto (19xx)'); return b; };
const amt = (input: Record<string, unknown>, k: string, label: string, required = true) => { const s = str(input, k); if (!s) { if (required) throw new ValidationError(`Ange ${label}`); return 0; } const a = parseAmount(s); if (a == null || a < 0 || (required && a === 0)) throw new ValidationError(`Ogiltigt belopp: ${label}`); return a; };
const past = (input: Record<string, unknown>, k: string, label: string) => { const d = date(input, k, label); if (d > today()) throw new ValidationError('Datum framåt i tiden'); return d; };
const lit = (n: number) => String(Math.round(n * 10) / 10).replace('.', ',');
const pct = (abv: number) => String(abv / 10).replace('.', ',');
const ym = (d: string) => d.slice(0, 7);

type Batch = { id: number; name: string; variety: string; started_on: string; abv: number; cost: number; liters: number | null; bottled_on: string | null; sold: number; cogs: number };
export async function overview(companyId: number) {
  const t = today(), year = t.slice(0, 4);
  const [harvests, batches, sales, taxes, untaxed] = await Promise.all([
    sql<{ variety: string; kg: number; year: string }[]>`SELECT variety, sum(kg)::float8 AS kg, to_char(day,'YYYY') AS year FROM wn_harvests WHERE company_id = ${companyId} AND day >= ${`${Number(year) - 2}-01-01`} GROUP BY variety, to_char(day,'YYYY') ORDER BY year DESC, variety`,
    sql<Batch[]>`SELECT id, name, variety, to_char(started_on,'YYYY-MM-DD') AS started_on, abv, cost::float8 AS cost, liters::float8 AS liters, to_char(bottled_on,'YYYY-MM-DD') AS bottled_on, sold::float8 AS sold, cogs::float8 AS cogs
      FROM wn_batches WHERE company_id = ${companyId} ORDER BY (bottled_on IS NULL) DESC, started_on DESC, id DESC LIMIT 100`,
    sql<{ id: number; batch: string; channel: Channel; buyer: string; liters: number; net: number; day: string }[]>`SELECT s.id, b.name AS batch, s.channel, s.buyer, s.liters::float8 AS liters, s.net::float8 AS net, to_char(s.day,'YYYY-MM-DD') AS day
      FROM wn_sales s JOIN wn_batches b ON b.id = s.batch_id WHERE s.company_id = ${companyId} ORDER BY s.day DESC, s.id DESC LIMIT 50`,
    sql<{ month: string; liters: number; tax: number }[]>`SELECT month, liters::float8 AS liters, tax::float8 AS tax FROM wn_taxes WHERE company_id = ${companyId} ORDER BY month DESC LIMIT 24`,
    untaxedMonths(companyId),
  ]);
  const kgBy = new Map(harvests.map((h) => [`${h.variety.toLowerCase()}|${h.year}`, h.kg]));
  return { harvests, sales, taxes, untaxed, batches: batches.map((b) => { const kg = kgBy.get(`${b.variety.toLowerCase()}|${b.started_on.slice(0, 4)}`) ?? 0;
    return { ...b, band: bandOf(b.abv), left: b.liters == null ? null : Math.round((b.liters - b.sold) * 10) / 10, yield: b.liters && kg ? yieldPerKg(b.liters, kg) : null }; }) };
}
/** Avslutade månader med skattepliktig försäljning som inte deklarerats */
async function untaxedMonths(companyId: number) {
  const rows = await sql<{ month: string }[]>`SELECT DISTINCT to_char(s.day,'YYYY-MM') AS month FROM wn_sales s WHERE s.company_id = ${companyId} AND s.abv > 22 AND s.day < date_trunc('month', ${today()}::date)
    AND NOT EXISTS (SELECT 1 FROM wn_taxes x WHERE x.company_id = s.company_id AND x.month = to_char(s.day,'YYYY-MM')) ORDER BY month`;
  return rows.map((r) => r.month);
}

export async function harvest(actor: Actor, input: Record<string, unknown>) {
  const variety = str(input, 'variety', { required: true, label: 'Druvsort eller frukt', max: 100 }); const kg = parseLiters(str(input, 'kg')); if (!kg) throw new ValidationError('Ange skörden i kilo');
  const d = past(input, 'day', 'Skördedag');
  const [ins] = await sql<{ id: number }[]>`INSERT INTO wn_harvests (company_id, variety, kg, day) VALUES (${actor.companyId}, ${variety}, ${kg}, ${d}) RETURNING id`;
  await auditBy(sql, actor, 'harvest', 'wn_harvest', ins.id, { kg });
  return `${lit(kg)} kg ${variety}`;
}

export async function startBatch(actor: Actor, input: Record<string, unknown>) {
  const name = str(input, 'name', { required: true, label: 'Namn', max: 100 }); const variety = str(input, 'variety', { label: 'Druvsort', max: 100 });
  const abv = parseAbv(str(input, 'abv')); if (abv == null) throw new ValidationError('Ange alkoholhalten (0–18 %) – starkare drycker är mellanprodukter med annan skatt'); const d = past(input, 'started_on', 'Startad');
  const [ins] = await sql<{ id: number }[]>`INSERT INTO wn_batches (company_id, name, variety, started_on, abv) VALUES (${actor.companyId}, ${name}, ${variety}, ${d}, ${abv}) ON CONFLICT (company_id, name) DO NOTHING RETURNING id`;
  if (!ins) throw new ConflictError(`Det finns redan en tillverkning som heter ${name}`);
  await auditBy(sql, actor, 'start', 'wn_batch', ins.id, { abv });
  return name;
}

export async function addCost(actor: Actor, id: number, input: Record<string, unknown>) {
  const gross = amt(input, 'gross', 'beloppet inklusive moms'); const rate = int(input, 'rate', 'Momssats'); if (![0, 6, 12, 25].includes(rate)) throw new ValidationError('Ogiltig momssats');
  const what = str(input, 'what', { required: true, label: 'Vad', max: 200 }); const d = past(input, 'day', 'Datum'); const bank = bankOf(input);
  return sql.begin(async (tx) => {
    const [b] = await tx<{ name: string; bottled_on: string | null }[]>`SELECT name, to_char(bottled_on,'YYYY-MM-DD') AS bottled_on FROM wn_batches WHERE id = ${id} AND company_id = ${actor.companyId} FOR UPDATE`;
    if (!b) throw new NotFoundError('Tillverkningen finns inte'); if (b.bottled_on) throw new ConflictError('Tillverkningen är redan buteljerad');
    const c = costLines(gross, rate, bank); await ensure(tx, actor.companyId, c.lines);
    await createVoucher(tx, { actor, date: d, description: `${what} till ${b.name}`, lines: fromSigned(c.lines), sourceType: 'winery_cost', sourceId: id });
    await tx`UPDATE wn_batches SET cost = cost + ${gross - c.vat} WHERE id = ${id}`;
    await auditBy(tx, actor, 'cost', 'wn_batch', id, { net: gross - c.vat });
    return gross - c.vat;
  });
}

export async function bottle(actor: Actor, id: number, input: Record<string, unknown>) {
  const liters = parseLiters(str(input, 'liters')); if (!liters) throw new ValidationError('Ange buteljerade liter'); const d = past(input, 'day', 'Buteljerad');
  return sql.begin(async (tx) => {
    const [b] = await tx<{ name: string; cost: number; bottled_on: string | null; started_on: string }[]>`SELECT name, cost::float8 AS cost, to_char(bottled_on,'YYYY-MM-DD') AS bottled_on, to_char(started_on,'YYYY-MM-DD') AS started_on
      FROM wn_batches WHERE id = ${id} AND company_id = ${actor.companyId} FOR UPDATE`;
    if (!b) throw new NotFoundError('Tillverkningen finns inte'); if (b.bottled_on) throw new ConflictError('Tillverkningen är redan buteljerad'); if (d < b.started_on) throw new ValidationError('Buteljering före start');
    const l = bottleLines(b.cost);
    if (l.length) { await ensure(tx, actor.companyId, l); await createVoucher(tx, { actor, date: d, description: `Buteljering ${b.name}: ${lit(liters)} liter`, lines: fromSigned(l), sourceType: 'winery_bottle', sourceId: id }); }
    await tx`UPDATE wn_batches SET liters = ${liters}, bottled_on = ${d} WHERE id = ${id}`;
    await auditBy(tx, actor, 'bottle', 'wn_batch', id, { liters, cost: b.cost });
    return b.name;
  });
}

export async function sell(actor: Actor, input: Record<string, unknown>) {
  const batchId = int(input, 'batch_id', 'Tillverkning'); const channel = str(input, 'channel') as Channel; if (!(channel in CHANNELS)) throw new ValidationError('Välj försäljningskanal');
  const buyer = str(input, 'buyer', { required: true, label: 'Köpare', max: 200 }); const liters = parseLiters(str(input, 'liters')); if (!liters) throw new ValidationError('Ange liter');
  const net = amt(input, 'net', 'beloppet exklusive moms'); const d = past(input, 'day', 'Datum'); const bank = channel === 'farm' ? bankOf(input) : 1930;
  return sql.begin(async (tx) => {
    const [b] = await tx<Batch[]>`SELECT id, name, abv, cost::float8 AS cost, liters::float8 AS liters, to_char(bottled_on,'YYYY-MM-DD') AS bottled_on, sold::float8 AS sold, cogs::float8 AS cogs
      FROM wn_batches WHERE id = ${batchId} AND company_id = ${actor.companyId} FOR UPDATE`;
    if (!b) throw new NotFoundError('Tillverkningen finns inte'); if (!b.bottled_on || b.liters == null) throw new ConflictError('Tillverkningen är inte buteljerad');
    if (d < b.bottled_on) throw new ValidationError('Försäljning före buteljering');
    const left = Math.round((b.liters - b.sold) * 10) / 10; if (liters > left + 1e-9) throw new ConflictError(`Det finns bara ${lit(left)} liter kvar av ${b.name}`);
    await tx`SELECT pg_advisory_xact_lock(hashtext(${'winery_tax:' + actor.companyId}))`;
    const [locked] = await tx<{ n: number }[]>`SELECT count(*)::int AS n FROM wn_taxes WHERE company_id = ${actor.companyId} AND month >= ${ym(d)}`;
    if (locked.n) throw new ConflictError(`Alkoholskatten för ${ym(d)} eller senare är redan deklarerad`);
    const cogs = cogsOf({ cost: b.cost, produced: b.liters, sold: b.sold, cogsSoFar: b.cogs, liters });
    const s = saleLines(channel, net, cogs, bank);
    const [ins] = await tx<{ id: number }[]>`INSERT INTO wn_sales (company_id, batch_id, channel, buyer, liters, abv, net, cogs, day) VALUES (${actor.companyId}, ${batchId}, ${channel}, ${buyer}, ${liters}, ${b.abv}, ${net}, ${cogs}, ${d}) RETURNING id`;
    await ensure(tx, actor.companyId, s.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `${b.name} ${lit(liters)} l (${pct(b.abv)} %): ${buyer} – ${CHANNELS[channel].toLowerCase()}`, lines: fromSigned(s.lines), sourceType: 'winery_sale', sourceId: ins.id });
    await tx`UPDATE wn_sales SET voucher_id = ${v.id} WHERE id = ${ins.id}`;
    await tx`UPDATE wn_batches SET sold = sold + ${liters}, cogs = cogs + ${cogs} WHERE id = ${batchId}`;
    await auditBy(tx, actor, 'sell', 'wn_sale', ins.id, { liters, net });
    return s.vat;
  });
}

/** Alkoholskatt för en avslutad månad: sålda liter per skatteklass × satsen i kronor per liter */
export async function declare(actor: Actor, input: Record<string, unknown>) {
  const month = str(input, 'month', { required: true, label: 'Månad', max: 7 }); if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new ValidationError('Ange månaden som ÅÅÅÅ-MM');
  if (month >= ym(today())) throw new ValidationError('Månaden är inte avslutad');
  const rates: Record<string, number> = {};
  for (const b of BANDS) rates[b.key] = amt(input, `rate_${b.key}`, `satsen för ${b.label}`, false);
  return sql.begin(async (tx) => {
    await tx`SELECT pg_advisory_xact_lock(hashtext(${'winery_tax:' + actor.companyId}))`;
    const rows = await tx<{ liters: number; abv: number }[]>`SELECT liters::float8 AS liters, abv FROM wn_sales WHERE company_id = ${actor.companyId} AND to_char(day,'YYYY-MM') = ${month}`;
    const r = wineTax(rows, rates);
    for (const l of r.lines) if (!rates[l.band]) throw new ValidationError(`Ange satsen för ${l.label}`);
    const liters = Math.round(r.lines.reduce((s, l) => s + l.liters, 0) * 10) / 10;
    const [ins] = await tx<{ id: number }[]>`INSERT INTO wn_taxes (company_id, month, liters, tax) VALUES (${actor.companyId}, ${month}, ${liters}, ${r.total}) ON CONFLICT (company_id, month) DO NOTHING RETURNING id`;
    if (!ins) throw new ConflictError(`Alkoholskatten för ${month} är redan deklarerad`);
    const l = taxLines(r.total);
    if (l.length) { await ensure(tx, actor.companyId, l);
      const v = await createVoucher(tx, { actor, date: monthEndOf(month), description: `Alkoholskatt vin ${month}: ${r.lines.map((x) => `${lit(x.liters)} l ${x.label}`).join(', ')}`, lines: fromSigned(l), sourceType: 'winery_tax', sourceId: ins.id });
      await tx`UPDATE wn_taxes SET voucher_id = ${v.id} WHERE id = ${ins.id}`; }
    await auditBy(tx, actor, 'declare', 'wn_tax', ins.id, { month, tax: r.total });
    return { month, tax: r.total };
  });
}

/** Att göra: avslutade månader med försäljning utan deklarerad alkoholskatt */
export async function todoCount(companyId: number) { return (await untaxedMonths(companyId)).length; }
