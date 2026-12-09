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
import { ACCOUNTS, buyLines, depLines, depreciatedThrough, prevMonth, rentLines, repairLines, returnLines, saleLines } from '@/lib/bike';

const NAMES: Record<number, string> = { [ACCOUNTS.repair]: 'Cykelreparationer, 6 % moms', [ACCOUNTS.sales]: 'Försäljning cyklar och tillbehör, 25 % moms', [ACCOUNTS.rental]: 'Cykeluthyrning, 25 % moms',
  [ACCOUNTS.damage]: 'Skadeersättning hyrcyklar (utan moms)', [ACCOUNTS.deposit]: 'Depositioner hyrcyklar', [ACCOUNTS.fleet]: 'Hyrcyklar', [ACCOUNTS.depreciation]: 'Avskrivning hyrcyklar',
  [ACCOUNTS.vat6]: 'Utgående moms 6 %', [ACCOUNTS.vat25]: 'Utgående moms 25 %', [ACCOUNTS.inVat]: 'Ingående moms' };
const ensure = async (tx: Tx, companyId: number, lines: { account: number }[]) => { for (const l of lines) if (NAMES[l.account]) await tx`INSERT INTO accounts (company_id, number, name) VALUES (${companyId}, ${l.account}, ${NAMES[l.account]}) ON CONFLICT DO NOTHING`; };
const bankOf = (input: Record<string, unknown>) => { const b = int(input, 'bank_account', 'Bankkonto'); if (b < 1900 || b > 1999) throw new ValidationError('Välj ett bankkonto (19xx)'); return b; };
const amt = (input: Record<string, unknown>, k: string, label: string, required = true) => { const s = str(input, k); if (!s) { if (required) throw new ValidationError(`Ange ${label}`); return 0; } const a = parseAmount(s); if (a == null || a < 0 || (required && a === 0)) throw new ValidationError(`Ogiltigt belopp: ${label}`); return a; };
const past = (input: Record<string, unknown>, k: string, label: string) => { const d = date(input, k, label); if (d > today()) throw new ValidationError('Datum framåt i tiden'); return d; };
const ym = (d: string) => d.slice(0, 7);
const kr = (o: number) => (o / 100).toFixed(2).replace('.', ',');
type Bike = { id: number; name: string; cost: number; acquired_on: string; depreciated: number };
const BCOLS = sql`id, name, cost::float8 AS cost, to_char(acquired_on,'YYYY-MM-DD') AS acquired_on, depreciated::float8 AS depreciated`;
type Rental = { id: number; bike: string; customer: string; from_day: string; days: number; gross: number; deposit: number; returned_on: string | null; kept: number };
const RCOLS = sql`r.id, b.name AS bike, r.customer, to_char(r.from_day,'YYYY-MM-DD') AS from_day, r.days, r.gross::float8 AS gross, r.deposit::float8 AS deposit, to_char(r.returned_on,'YYYY-MM-DD') AS returned_on, r.kept::float8 AS kept`;

export async function overview(companyId: number) {
  const t = today(), last = prevMonth(t);
  const [days, bikes, rentals] = await Promise.all([
    sql<{ id: number; day: string; repair: number; sales: number }[]>`SELECT id, to_char(day,'YYYY-MM-DD') AS day, repair::float8 AS repair, sales::float8 AS sales FROM cy_days WHERE company_id = ${companyId} ORDER BY day DESC LIMIT 14`,
    sql<(Bike & { out: number })[]>`SELECT ${BCOLS}, (SELECT count(*)::int FROM cy_rentals r WHERE r.bike_id = cy_bikes.id AND r.returned_on IS NULL) AS out FROM cy_bikes WHERE company_id = ${companyId} ORDER BY name`,
    sql<Rental[]>`SELECT ${RCOLS} FROM cy_rentals r JOIN cy_bikes b ON b.id = r.bike_id WHERE r.company_id = ${companyId} AND (r.returned_on IS NULL OR r.returned_on >= ${addDays(t, -60)}) ORDER BY r.returned_on IS NOT NULL, r.from_day DESC, r.id DESC LIMIT 100`,
  ]);
  return { last, days, bikes: bikes.map((b) => ({ ...b, book: b.cost - b.depreciated, pending: Math.max(0, depreciatedThrough(b.cost, b.acquired_on, last) - b.depreciated) })),
    rentals: rentals.map((r) => ({ ...r, due: addDays(r.from_day, r.days), late: !r.returned_on && addDays(r.from_day, r.days) < t })) };
}

/** Dagskassa: reparationer 6 % och försäljning 25 % */
export async function day(actor: Actor, input: Record<string, unknown>) {
  const repair = amt(input, 'repair', 'reparationer', false), sales = amt(input, 'sales', 'försäljning', false); if (!repair && !sales) throw new ValidationError('Ange dagens försäljning');
  const d = past(input, 'day', 'Datum'); const bank = bankOf(input);
  return sql.begin(async (tx) => {
    const a = repairLines(repair, bank), b = saleLines(sales, bank);
    const [ins] = await tx<{ id: number }[]>`INSERT INTO cy_days (company_id, day, repair, sales) VALUES (${actor.companyId}, ${d}, ${repair}, ${sales}) ON CONFLICT (company_id, day) DO NOTHING RETURNING id`;
    if (!ins) throw new ConflictError(`Dagskassan för ${d} är redan bokförd`);
    const lines = [...a.lines, ...b.lines]; await ensure(tx, actor.companyId, lines);
    await createVoucher(tx, { actor, date: d, description: `Dagskassa cykelverkstad ${d}`, lines: fromSigned(lines), sourceType: 'bike_day', sourceId: ins.id });
    await auditBy(tx, actor, 'day', 'cy_day', ins.id, { repair, sales });
    return a.vat + b.vat;
  });
}

export async function addBike(actor: Actor, input: Record<string, unknown>) {
  const name = str(input, 'name', { required: true, label: 'Hyrcykel', max: 100 }); const gross = amt(input, 'gross', 'priset inklusive moms');
  const rate = int(input, 'rate', 'Moms'); if (rate !== 25 && rate !== 0) throw new ValidationError('Välj momssats'); const d = past(input, 'acquired_on', 'Köpt'); const bank = bankOf(input);
  return sql.begin(async (tx) => {
    const r = buyLines(gross, rate, bank);
    const [ins] = await tx<{ id: number }[]>`INSERT INTO cy_bikes (company_id, name, cost, acquired_on) VALUES (${actor.companyId}, ${name}, ${r.net}, ${d}) ON CONFLICT (company_id, name) DO NOTHING RETURNING id`;
    if (!ins) throw new ConflictError(`Det finns redan en hyrcykel som heter ${name}`);
    await ensure(tx, actor.companyId, r.lines);
    await createVoucher(tx, { actor, date: d, description: `Köp av hyrcykel ${name}`, lines: fromSigned(r.lines), sourceType: 'bike_buy', sourceId: ins.id });
    await auditBy(tx, actor, 'add_bike', 'cy_bike', ins.id, { cost: r.net });
    return r.net;
  });
}

export async function depreciate(actor: Actor, input: Record<string, unknown>) {
  const month = str(input, 'month', { required: true, label: 'Månad', max: 7 }); if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new ValidationError('Ange månaden som ÅÅÅÅ-MM');
  if (month >= ym(today())) throw new ValidationError('Månaden är inte avslutad');
  return sql.begin(async (tx) => {
    const bikes = await tx<Bike[]>`SELECT ${BCOLS} FROM cy_bikes WHERE company_id = ${actor.companyId} AND depreciated < cost ORDER BY id FOR UPDATE`;
    let total = 0;
    for (const b of bikes) { const a = depreciatedThrough(b.cost, b.acquired_on, month) - b.depreciated; if (a <= 0) continue; total += a; await tx`UPDATE cy_bikes SET depreciated = depreciated + ${a} WHERE id = ${b.id}`; }
    if (!total) throw new ConflictError(`Inget att skriva av t.o.m. ${month}`);
    const l = depLines(total); await ensure(tx, actor.companyId, l);
    await createVoucher(tx, { actor, date: monthEndOf(month), description: `Avskrivning hyrcyklar t.o.m. ${month}`, lines: fromSigned(l), sourceType: 'bike_depreciation', sourceId: null });
    await auditBy(tx, actor, 'depreciate', 'cy_bike', null, { month, total });
    return total;
  });
}

/** Uthyrning: hyran med 25 % moms och depositionen som skuld; en cykel kan bara vara uthyrd en gång i taget */
export async function rent(actor: Actor, input: Record<string, unknown>) {
  const bikeId = int(input, 'bike_id', 'Hyrcykel'); const customer = str(input, 'customer', { required: true, label: 'Kund', max: 200 });
  const days = int(input, 'days', 'Dagar'); if (days < 1 || days > 60) throw new ValidationError('Ange antal dagar (1–60)');
  const gross = amt(input, 'gross', 'hyran inklusive moms'); const deposit = amt(input, 'deposit', 'depositionen', false); const d = past(input, 'from_day', 'Från'); const bank = bankOf(input);
  return sql.begin(async (tx) => {
    const [b] = await tx<Bike[]>`SELECT ${BCOLS} FROM cy_bikes WHERE id = ${bikeId} AND company_id = ${actor.companyId} FOR UPDATE`; if (!b) throw new NotFoundError('Hyrcykeln finns inte');
    if (d < b.acquired_on) throw new ValidationError('Uthyrning före köpet');
    const [ins] = await tx<{ id: number }[]>`INSERT INTO cy_rentals (company_id, bike_id, customer, from_day, days, gross, deposit) VALUES (${actor.companyId}, ${bikeId}, ${customer}, ${d}, ${days}, ${gross}, ${deposit})
      ON CONFLICT (bike_id) WHERE returned_on IS NULL DO NOTHING RETURNING id`;
    if (!ins) throw new ConflictError(`${b.name} är redan uthyrd`);
    const r = rentLines(gross, deposit, bank); await ensure(tx, actor.companyId, r.lines);
    await createVoucher(tx, { actor, date: d, description: `Uthyrning ${b.name} ${days} dagar: ${customer}`, lines: fromSigned(r.lines), sourceType: 'bike_rental', sourceId: ins.id });
    await auditBy(tx, actor, 'rent', 'cy_rental', ins.id, { gross, deposit });
    return r.vat;
  });
}

/** Återlämning: depositionen tillbaka med avdrag för skador (skadestånd utan moms) */
export async function giveBack(actor: Actor, id: number, input: Record<string, unknown>) {
  const kept = amt(input, 'kept', 'skadeavdraget', false); const d = past(input, 'day', 'Återlämnad'); const bank = bankOf(input);
  return sql.begin(async (tx) => {
    const [r] = await tx<Rental[]>`SELECT ${RCOLS} FROM cy_rentals r JOIN cy_bikes b ON b.id = r.bike_id WHERE r.id = ${id} AND r.company_id = ${actor.companyId} FOR UPDATE OF r`;
    if (!r) throw new NotFoundError('Uthyrningen finns inte'); if (r.returned_on) throw new ConflictError(`${r.bike} är redan återlämnad`); if (d < r.from_day) throw new ValidationError('Återlämnad före uthyrningen');
    if (kept > r.deposit) throw new ValidationError(`Depositionen är ${kr(r.deposit)} kr`);
    const x = returnLines(r.deposit, kept, bank);
    if (x.lines.length) { await ensure(tx, actor.companyId, x.lines); await createVoucher(tx, { actor, date: d, description: `Återlämning ${r.bike}: ${r.customer}${kept ? ' (skadeavdrag)' : ''}`, lines: fromSigned(x.lines), sourceType: 'bike_return', sourceId: id }); }
    await tx`UPDATE cy_rentals SET returned_on = ${d}, kept = ${kept} WHERE id = ${id}`;
    await auditBy(tx, actor, 'return', 'cy_rental', id, { kept });
    return x.refund;
  });
}

/** Att göra: hyrcyklar som inte lämnats tillbaka i tid */
export async function todoCount(companyId: number) {
  const [r] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM cy_rentals WHERE company_id = ${companyId} AND returned_on IS NULL AND from_day + days < ${today()}::date`; return r.n;
}
