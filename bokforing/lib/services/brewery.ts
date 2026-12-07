import 'server-only';
import { sql, type Tx } from '@/lib/db';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors';
import { auditBy } from '@/lib/server/audit';
import { createVoucher } from '@/lib/server/ledger';
import { fromSigned } from '@/lib/ledger-lines';
import { parseAmount } from '@/lib/money';
import { today } from '@/lib/format';
import { date, int, str } from './input';
import type { Actor } from './actor';
import { ACCOUNTS, YIELD_WARN_PCT, alcoholTax, cogsOf, costLines, packageLines, pantSettleLines, parseAbv, parseLiters, saleLines, taxLines, yieldLossPct } from '@/lib/brewery';

const NAMES: Record<number, string> = { [ACCOUNTS.sales]: 'Försäljning öl, 25 % moms', [ACCOUNTS.wip]: 'Pågående tillverkning, bryggning', [ACCOUNTS.finished]: 'Färdiga varor, öl', [ACCOUNTS.cogs]: 'Kostnad sålt öl',
  [ACCOUNTS.tax]: 'Alkoholskatt', [ACCOUNTS.pant]: 'Pantskuld Returpack', [ACCOUNTS.taxLiability]: 'Särskilda punktskatter', [ACCOUNTS.vat25]: 'Utgående moms 25 %', [ACCOUNTS.inVat]: 'Ingående moms', [ACCOUNTS.receivable]: 'Kundfordringar' };
const ensure = async (tx: Tx, companyId: number, lines: { account: number }[]) => { for (const l of lines) if (NAMES[l.account]) await tx`INSERT INTO accounts (company_id, number, name) VALUES (${companyId}, ${l.account}, ${NAMES[l.account]}) ON CONFLICT DO NOTHING`; };
const bankOf = (input: Record<string, unknown>) => { const b = int(input, 'bank_account', 'Bankkonto'); if (b < 1900 || b > 1999) throw new ValidationError('Välj ett bankkonto (19xx)'); return b; };
const amt = (input: Record<string, unknown>, k: string, label: string, required = true) => { const s = str(input, k); if (!s) { if (required) throw new ValidationError(`Ange ${label}`); return 0; } const a = parseAmount(s); if (a == null || a < 0 || (required && a === 0)) throw new ValidationError(`Ogiltigt belopp: ${label}`); return a; };
const past = (input: Record<string, unknown>, k: string, label: string) => { const d = date(input, k, label); if (d > today()) throw new ValidationError('Datum framåt i tiden'); return d; };
const liters = (input: Record<string, unknown>, k: string, label: string) => { const v = parseLiters(str(input, k)); if (v == null) throw new ValidationError(`Ange ${label} i liter`); return v; };
const rateOf = (input: Record<string, unknown>) => { const r = int(input, 'vat_rate', 'Momssats'); if (![25, 12, 6, 0].includes(r)) throw new ValidationError('Ogiltig momssats'); return r; };

type Batch = { id: number; name: string; style: string; abv: number; planned_liters: number; cost: number; produced_liters: number | null; packaged_on: string | null; best_before: string | null; sold_liters: number; cogs: number; created_on: string };
const B = sql`id, name, style, abv, planned_liters::float8 AS planned_liters, cost::float8 AS cost, produced_liters::float8 AS produced_liters, to_char(packaged_on,'YYYY-MM-DD') AS packaged_on,
  to_char(best_before,'YYYY-MM-DD') AS best_before, sold_liters::float8 AS sold_liters, cogs::float8 AS cogs, to_char(created_on,'YYYY-MM-DD') AS created_on`;
const prevMonth = (t: string) => { const y = Number(t.slice(0, 4)), m = Number(t.slice(5, 7)); return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`; };

export async function overview(companyId: number) {
  const t = today();
  const [batches, sales, returns, [pant]] = await Promise.all([
    sql<Batch[]>`SELECT ${B} FROM brew_batches WHERE company_id = ${companyId} ORDER BY (packaged_on IS NULL) DESC, created_on DESC, id DESC LIMIT 100`,
    sql<{ id: number; batch: string; customer: string; day: string; liters: number; units: number; beer_net: number; pant_net: number }[]>`SELECT s.id, b.name AS batch, s.customer, to_char(s.day,'YYYY-MM-DD') AS day,
      s.liters::float8 AS liters, s.units, s.beer_net::float8 AS beer_net, s.pant_net::float8 AS pant_net FROM brew_sales s JOIN brew_batches b ON b.id = s.batch_id WHERE s.company_id = ${companyId} ORDER BY s.day DESC, s.id DESC LIMIT 50`,
    sql<{ period: string; rate: number; basis: number; tax: number }[]>`SELECT period, rate::float8 AS rate, basis::float8 AS basis, tax::float8 AS tax FROM brew_tax_returns WHERE company_id = ${companyId} ORDER BY period DESC LIMIT 12`,
    sql<{ charged: number; settled: number }[]>`SELECT (SELECT coalesce(sum(pant_net),0)::float8 FROM brew_sales WHERE company_id = ${companyId}) AS charged,
      (SELECT coalesce(sum(net),0)::float8 FROM brew_pant_settlements WHERE company_id = ${companyId}) AS settled`,
  ]);
  return {
    batches: batches.map((b) => {
      const left = b.produced_liters == null ? 0 : Math.round((b.produced_liters - b.sold_liters) * 10) / 10;
      const loss = b.produced_liters == null ? 0 : yieldLossPct(b.planned_liters, b.produced_liters);
      return { ...b, left, loss, highLoss: loss > YIELD_WARN_PCT, expired: !!b.best_before && b.best_before < t && left > 0 };
    }),
    sales, returns, pantLiability: pant.charged - pant.settled, period: prevMonth(t), lastRate: returns[0]?.rate ?? null,
  };
}

export async function createBatch(actor: Actor, input: Record<string, unknown>) {
  const name = str(input, 'name', { required: true, label: 'Batch', max: 120 }); const style = str(input, 'style', { max: 120 });
  const abv = parseAbv(str(input, 'abv')); if (abv == null) throw new ValidationError('Ange alkoholhalt i volymprocent');
  const planned = liters(input, 'planned_liters', 'planerad volym');
  const ins = await sql<{ id: number }[]>`INSERT INTO brew_batches (company_id, name, style, abv, planned_liters, created_on) VALUES (${actor.companyId}, ${name}, ${style}, ${abv}, ${planned}, ${today()})
    ON CONFLICT (company_id, name) DO NOTHING RETURNING id`;
  if (!ins.length) throw new ConflictError('Det finns redan en batch med det namnet');
  await auditBy(sql, actor, 'create', 'brew_batch', ins[0].id, { abv, planned });
  return name;
}

export async function addCost(actor: Actor, id: number, input: Record<string, unknown>) {
  const description = str(input, 'description', { required: true, label: 'Beskrivning', max: 200 });
  const gross = amt(input, 'gross', 'beloppet inklusive moms'); const rate = rateOf(input); const d = past(input, 'day', 'Datum'); const bank = bankOf(input);
  return sql.begin(async (tx) => {
    const [b] = await tx<Batch[]>`SELECT ${B} FROM brew_batches WHERE id = ${id} AND company_id = ${actor.companyId} FOR UPDATE`;
    if (!b) throw new NotFoundError('Batchen');
    if (b.packaged_on) throw new ConflictError('Batchen är redan tappad – kostnader kan inte längre läggas på den');
    const r = costLines(gross, rate, bank);
    const ins = await tx<{ id: number }[]>`INSERT INTO brew_costs (company_id, batch_id, day, description, gross, net, vat) VALUES (${actor.companyId}, ${id}, ${d}, ${description}, ${gross}, ${r.net}, ${r.vat}) RETURNING id`;
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `Bryggkostnad ${b.name}: ${description}`, lines: fromSigned(r.lines), sourceType: 'brew_cost', sourceId: ins[0].id });
    await tx`UPDATE brew_costs SET voucher_id = ${v.id} WHERE id = ${ins[0].id}`;
    await tx`UPDATE brew_batches SET cost = cost + ${r.net} WHERE id = ${id}`;
    await auditBy(tx, actor, 'cost', 'brew_batch', id, { net: r.net });
    return r.net;
  });
}

export async function packageBatch(actor: Actor, id: number, input: Record<string, unknown>) {
  const produced = liters(input, 'produced_liters', 'tappad volym'); const d = past(input, 'day', 'Tappningsdatum'); const bb = date(input, 'best_before', 'Bäst före');
  if (bb <= d) throw new ValidationError('Bäst före måste vara efter tappningen');
  return sql.begin(async (tx) => {
    const [b] = await tx<Batch[]>`SELECT ${B} FROM brew_batches WHERE id = ${id} AND company_id = ${actor.companyId} FOR UPDATE`;
    if (!b) throw new NotFoundError('Batchen');
    if (b.packaged_on) throw new ConflictError('Batchen är redan tappad');
    if (b.cost <= 0) throw new ValidationError('Batchen har inga kostnader att flytta till lager');
    const [{ last }] = await tx<{ last: string | null }[]>`SELECT to_char(max(day),'YYYY-MM-DD') AS last FROM brew_costs WHERE batch_id = ${id}`;
    if (last && d < last) throw new ValidationError('Tappningsdatum före sista bryggkostnaden');
    const lines = packageLines(b.cost);
    await ensure(tx, actor.companyId, lines);
    await createVoucher(tx, { actor, date: d, description: `Tappning ${b.name}: ${produced} liter`, lines: fromSigned(lines), sourceType: 'brew_package', sourceId: id });
    await tx`UPDATE brew_batches SET produced_liters = ${produced}, packaged_on = ${d}, best_before = ${bb} WHERE id = ${id}`;
    await auditBy(tx, actor, 'package', 'brew_batch', id, { produced, cost: b.cost });
    return yieldLossPct(b.planned_liters, produced);
  });
}

export async function sell(actor: Actor, id: number, input: Record<string, unknown>) {
  const customer = str(input, 'customer', { required: true, label: 'Kund', max: 200 }); const qty = liters(input, 'liters', 'volym');
  const beerNet = amt(input, 'beer_net', 'priset för ölet exklusive moms'); const units = int(input, 'units', 'Antal förpackningar med pant');
  if (units < 0 || units > 1_000_000) throw new ValidationError('Ogiltigt antal förpackningar');
  const pantEach = amt(input, 'pant_each', 'pant per förpackning', false);
  if (units > 0 && !pantEach) throw new ValidationError('Ange pant per förpackning');
  const d = past(input, 'day', 'Fakturadatum');
  return sql.begin(async (tx) => {
    const [b] = await tx<Batch[]>`SELECT ${B} FROM brew_batches WHERE id = ${id} AND company_id = ${actor.companyId} FOR UPDATE`;
    if (!b) throw new NotFoundError('Batchen');
    if (!b.packaged_on || b.produced_liters == null) throw new ConflictError('Batchen är inte tappad än');
    if (d < b.packaged_on) throw new ValidationError('Fakturadatum före tappningen');
    await tx`SELECT pg_advisory_xact_lock(hashtext(${'brew_tax:' + actor.companyId}))`;
    if (Math.round((b.sold_liters + qty) * 10) > Math.round(b.produced_liters * 10)) throw new ValidationError(`Det finns bara ${Math.round((b.produced_liters - b.sold_liters) * 10) / 10} liter kvar`);
    const [locked] = await tx<{ n: number }[]>`SELECT count(*)::int AS n FROM brew_tax_returns WHERE company_id = ${actor.companyId} AND period = ${d.slice(0, 7)}`;
    if (locked.n) throw new ConflictError('Alkoholskatten för månaden är redan deklarerad – välj ett senare datum');
    const cogs = cogsOf({ cost: b.cost, produced: b.produced_liters, sold: b.sold_liters, cogsSoFar: b.cogs, liters: qty });
    const pantNet = units * pantEach;
    const r = saleLines({ beerNet, pantNet, cogs });
    const ins = await tx<{ id: number }[]>`INSERT INTO brew_sales (company_id, batch_id, customer, day, liters, units, beer_net, pant_net, vat, cogs) VALUES (${actor.companyId}, ${id}, ${customer}, ${d}, ${qty}, ${units}, ${beerNet}, ${pantNet}, ${r.vat}, ${cogs}) RETURNING id`;
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `Försäljning öl ${b.name}: ${customer}, ${qty} liter`, lines: fromSigned(r.lines), sourceType: 'brew_sale', sourceId: ins[0].id });
    await tx`UPDATE brew_sales SET voucher_id = ${v.id} WHERE id = ${ins[0].id}`;
    await tx`UPDATE brew_batches SET sold_liters = sold_liters + ${qty}, cogs = cogs + ${cogs} WHERE id = ${id}`;
    await auditBy(tx, actor, 'sell', 'brew_batch', id, { liters: qty, beerNet, pantNet });
    return r.gross;
  });
}

/** Alkoholskatt för en avslutad månad: sålda liter i månaden × volymprocent × skattesats */
export async function declareTax(actor: Actor, input: Record<string, unknown>) {
  const period = str(input, 'period', { required: true, label: 'Period' });
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) throw new ValidationError('Period måste anges som ÅÅÅÅ-MM');
  const [y, m] = period.split('-').map(Number);
  const end = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  if (end >= today()) throw new ValidationError('Månaden är inte slut än');
  const rs = str(input, 'rate'); const rv = Number(rs.replace(/\s/g, '').replace(',', '.'));
  if (!rs || !Number.isFinite(rv) || rv <= 0 || rv > 100) throw new ValidationError('Ange skattesatsen i kronor per volymprocent och liter');
  const rate = Math.round(rv * 100);
  return sql.begin(async (tx) => {
    await tx`SELECT pg_advisory_xact_lock(hashtext(${'brew_tax:' + actor.companyId}))`;
    const rows = await tx<{ liters: number; abv: number }[]>`SELECT s.liters::float8 AS liters, b.abv FROM brew_sales s JOIN brew_batches b ON b.id = s.batch_id
      WHERE s.company_id = ${actor.companyId} AND s.day BETWEEN ${period + '-01'} AND ${end}`;
    const r = alcoholTax(rows, rate);
    if (!r.tax) throw new ValidationError('Ingen skattepliktig försäljning under månaden');
    const ins = await tx<{ id: number }[]>`INSERT INTO brew_tax_returns (company_id, period, rate, basis, tax) VALUES (${actor.companyId}, ${period}, ${rate}, ${r.basis}, ${r.tax}) ON CONFLICT (company_id, period) DO NOTHING RETURNING id`;
    if (!ins.length) throw new ConflictError('Månaden är redan deklarerad');
    const lines = taxLines(r.tax);
    await ensure(tx, actor.companyId, lines);
    const v = await createVoucher(tx, { actor, date: end, description: `Alkoholskatt ${period}`, lines: fromSigned(lines), sourceType: 'brew_tax', sourceId: ins[0].id });
    await tx`UPDATE brew_tax_returns SET voucher_id = ${v.id} WHERE id = ${ins[0].id}`;
    await auditBy(tx, actor, 'declare', 'brew_tax', ins[0].id, { period, basis: r.basis, tax: r.tax });
    return r.tax;
  });
}

/** Returpacks faktura för pant: minskar pantskulden */
export async function settlePant(actor: Actor, input: Record<string, unknown>) {
  const net = amt(input, 'net', 'pantbeloppet exklusive moms'); const d = past(input, 'day', 'Datum'); const bank = bankOf(input);
  return sql.begin(async (tx) => {
    await tx`SELECT pg_advisory_xact_lock(hashtext(${'brew_pant:' + actor.companyId}))`;
    const [p] = await tx<{ charged: number; settled: number }[]>`SELECT (SELECT coalesce(sum(pant_net),0)::float8 FROM brew_sales WHERE company_id = ${actor.companyId}) AS charged,
      (SELECT coalesce(sum(net),0)::float8 FROM brew_pant_settlements WHERE company_id = ${actor.companyId}) AS settled`;
    if (net > p.charged - p.settled) throw new ValidationError('Beloppet är större än pantskulden');
    const r = pantSettleLines(net, bank);
    const ins = await tx<{ id: number }[]>`INSERT INTO brew_pant_settlements (company_id, day, net, vat) VALUES (${actor.companyId}, ${d}, ${net}, ${r.vat}) RETURNING id`;
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: d, description: 'Pantavräkning Returpack', lines: fromSigned(r.lines), sourceType: 'brew_pant', sourceId: ins[0].id });
    await tx`UPDATE brew_pant_settlements SET voucher_id = ${v.id} WHERE id = ${ins[0].id}`;
    await auditBy(tx, actor, 'create', 'brew_pant', ins[0].id, { net });
    return net;
  });
}

/** Att göra: batcher med osålt öl efter bäst före-datum */
export async function todoCount(companyId: number) {
  const [r] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM brew_batches WHERE company_id = ${companyId} AND best_before < ${today()} AND produced_liters > sold_liters`;
  return r.n;
}
