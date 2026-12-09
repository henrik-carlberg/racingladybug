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
import { ACCOUNTS, cardLines, dayLines, meterGap, parseLiters, prevMonth, recognizeLines, settleLines, washValue } from '@/lib/fuel';

const NAMES: Record<number, string> = { [ACCOUNTS.food]: 'Butiksförsäljning livsmedel, 12 % moms', [ACCOUNTS.goods]: 'Butiksförsäljning övriga varor, 25 % moms', [ACCOUNTS.wash]: 'Biltvätt, 25 % moms',
  [ACCOUNTS.commission]: 'Provision drivmedel (kommission)', [ACCOUNTS.washDeferred]: 'Förutbetalda tvättkort', [ACCOUNTS.oil]: 'Skuld till oljebolaget, drivmedelskassa',
  [ACCOUNTS.vat12]: 'Utgående moms 12 %', [ACCOUNTS.vat25]: 'Utgående moms 25 %', [ACCOUNTS.inVat]: 'Ingående moms' };
const ensure = async (tx: Tx, companyId: number, lines: { account: number }[]) => { for (const l of lines) if (NAMES[l.account]) await tx`INSERT INTO accounts (company_id, number, name) VALUES (${companyId}, ${l.account}, ${NAMES[l.account]}) ON CONFLICT DO NOTHING`; };
const bankOf = (input: Record<string, unknown>) => { const b = int(input, 'bank_account', 'Bankkonto'); if (b < 1900 || b > 1999) throw new ValidationError('Välj ett bankkonto (19xx)'); return b; };
const amt = (input: Record<string, unknown>, k: string, label: string, required = true) => { const s = str(input, k); if (!s) { if (required) throw new ValidationError(`Ange ${label}`); return 0; } const a = parseAmount(s); if (a == null || a < 0 || (required && a === 0)) throw new ValidationError(`Ogiltigt belopp: ${label}`); return a; };
const past = (input: Record<string, unknown>, k: string, label: string) => { const d = date(input, k, label); if (d > today()) throw new ValidationError('Datum framåt i tiden'); return d; };
const ym = (d: string) => d.slice(0, 7);
const lit = (n: number) => String(n).replace('.', ',');
const monthOf = (input: Record<string, unknown>, k = 'period') => { const m = str(input, k, { required: true, label: 'Månad', max: 7 }); if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(m)) throw new ValidationError('Ange månaden som ÅÅÅÅ-MM'); return m; };
const litersOf = (input: Record<string, unknown>, k: string, label: string) => { const l = parseLiters(str(input, k) || '0'); if (l == null) throw new ValidationError(`Ogiltigt värde: ${label}`); return l; };
type Card = { id: number; customer: string; washes: number; used: number; gross: number; net: number; recognized: number; sold_on: string };
const CCOLS = sql`id, customer, washes, used, gross::float8 AS gross, net::float8 AS net, recognized::float8 AS recognized, to_char(sold_on,'YYYY-MM-DD') AS sold_on`;
async function openMonths(db: Tx | typeof sql, companyId: number) {
  return db<{ month: string; fuel: number }[]>`SELECT to_char(d.day,'YYYY-MM') AS month, sum(d.fuel)::float8 AS fuel FROM fs_days d WHERE d.company_id = ${companyId} AND d.fuel > 0
    AND NOT EXISTS (SELECT 1 FROM fs_settlements s WHERE s.company_id = d.company_id AND s.period = to_char(d.day,'YYYY-MM')) GROUP BY 1 ORDER BY 1`;
}

export async function overview(companyId: number) {
  const t = today(), from = `${prevMonth(prevMonth(t))}-01`;
  const [days, open, settlements, cards, pumps, metered, reported] = await Promise.all([
    sql<{ id: number; day: string; fuel: number; liters: number; food: number; goods: number; wash: number }[]>`SELECT id, to_char(day,'YYYY-MM-DD') AS day, fuel::float8 AS fuel, liters::float8 AS liters, food::float8 AS food, goods::float8 AS goods, wash::float8 AS wash
      FROM fs_days WHERE company_id = ${companyId} ORDER BY day DESC LIMIT 31`,
    openMonths(sql, companyId),
    sql<{ period: string; fuel: number; commission: number; day: string }[]>`SELECT period, fuel::float8 AS fuel, commission::float8 AS commission, to_char(day,'YYYY-MM-DD') AS day FROM fs_settlements WHERE company_id = ${companyId} ORDER BY period DESC LIMIT 12`,
    sql<Card[]>`SELECT ${CCOLS} FROM fs_cards WHERE company_id = ${companyId} ORDER BY (used < washes) DESC, sold_on DESC, id DESC LIMIT 100`,
    sql<{ id: number; name: string; reading: number; read_on: string }[]>`SELECT id, name, reading::float8 AS reading, to_char(read_on,'YYYY-MM-DD') AS read_on FROM fs_pumps WHERE company_id = ${companyId} ORDER BY name`,
    sql<{ month: string; liters: number }[]>`SELECT to_char(day,'YYYY-MM') AS month, sum(liters)::float8 AS liters FROM fs_readings WHERE company_id = ${companyId} AND day >= ${from} GROUP BY 1`,
    sql<{ month: string; liters: number }[]>`SELECT to_char(day,'YYYY-MM') AS month, sum(liters)::float8 AS liters FROM fs_days WHERE company_id = ${companyId} AND day >= ${from} GROUP BY 1`,
  ]);
  const months = [...new Set([...metered.map((m) => m.month), ...reported.map((m) => m.month)])].sort().reverse();
  const meter = months.map((m) => { const a = metered.find((x) => x.month === m)?.liters ?? 0, b = reported.find((x) => x.month === m)?.liters ?? 0; return { month: m, metered: a, reported: b, gap: meterGap(a, b) }; });
  return { days, open: open.map((o) => ({ ...o, closed: o.month < ym(t) })), settlements, cards, pumps, meter, last: prevMonth(t) };
}

/** Dagskassa: drivmedel för oljebolagets räkning (med liter för mätarkontrollen), butik och tvätt */
export async function day(actor: Actor, input: Record<string, unknown>) {
  const fuel = amt(input, 'fuel', 'drivmedel', false), food = amt(input, 'food', 'butik livsmedel', false), goods = amt(input, 'goods', 'butik övrigt', false), wash = amt(input, 'wash', 'biltvätt', false);
  if (!fuel && !food && !goods && !wash) throw new ValidationError('Ange dagens försäljning');
  const liters = litersOf(input, 'liters', 'liter'); if (fuel && !liters) throw new ValidationError('Ange sålda liter drivmedel');
  const d = past(input, 'day', 'Datum'); const bank = bankOf(input);
  return sql.begin(async (tx) => {
    await tx`SELECT pg_advisory_xact_lock(hashtext(${'fuel_settle:' + actor.companyId}))`;
    const [s] = await tx<{ n: number }[]>`SELECT count(*)::int AS n FROM fs_settlements WHERE company_id = ${actor.companyId} AND period = ${ym(d)}`;
    if (s.n) throw new ConflictError(`Drivmedel för ${ym(d)} är redan avräknat med oljebolaget`);
    const r = dayLines({ fuel, food, goods, wash, bank });
    const [ins] = await tx<{ id: number }[]>`INSERT INTO fs_days (company_id, day, fuel, liters, food, goods, wash) VALUES (${actor.companyId}, ${d}, ${fuel}, ${liters}, ${food}, ${goods}, ${wash}) ON CONFLICT (company_id, day) DO NOTHING RETURNING id`;
    if (!ins) throw new ConflictError(`Dagskassan för ${d} är redan bokförd`);
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `Dagskassa ${d}${fuel ? ` (drivmedel ${lit(liters)} l för oljebolagets räkning)` : ''}`, lines: fromSigned(r.lines), sourceType: 'fuel_day', sourceId: ins.id });
    await tx`UPDATE fs_days SET voucher_id = ${v.id} WHERE id = ${ins.id}`;
    await auditBy(tx, actor, 'day', 'fs_day', ins.id, { fuel, food, goods, wash });
    return r.vat;
  });
}

/** Månadsavräkning: månadens drivmedelskassa betalas till oljebolaget med avdrag för provisionen (25 % moms) */
export async function settle(actor: Actor, input: Record<string, unknown>) {
  const period = monthOf(input); if (period >= ym(today())) throw new ValidationError('Avräkna avslutade månader');
  const commission = amt(input, 'commission', 'provisionen exklusive moms'); const d = past(input, 'day', 'Betald'); const bank = bankOf(input);
  return sql.begin(async (tx) => {
    await tx`SELECT pg_advisory_xact_lock(hashtext(${'fuel_settle:' + actor.companyId}))`;
    const [f] = await tx<{ fuel: number }[]>`SELECT coalesce(sum(fuel),0)::float8 AS fuel FROM fs_days WHERE company_id = ${actor.companyId} AND to_char(day,'YYYY-MM') = ${period}`;
    if (!f.fuel) throw new ConflictError(`Ingen drivmedelsförsäljning ${period}`);
    if (commission * 1.25 > f.fuel) throw new ConflictError('Provisionen är större än drivmedelskassan');
    const r = settleLines(f.fuel, commission, bank);
    const [ins] = await tx<{ id: number }[]>`INSERT INTO fs_settlements (company_id, period, fuel, commission, day) VALUES (${actor.companyId}, ${period}, ${f.fuel}, ${commission}, ${d}) ON CONFLICT (company_id, period) DO NOTHING RETURNING id`;
    if (!ins) throw new ConflictError(`Drivmedel för ${period} är redan avräknat med oljebolaget`);
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: d < monthEndOf(period) ? monthEndOf(period) : d, description: `Avräkning oljebolaget ${period}`, lines: fromSigned(r.lines), sourceType: 'fuel_settlement', sourceId: ins.id });
    await tx`UPDATE fs_settlements SET voucher_id = ${v.id} WHERE id = ${ins.id}`;
    await auditBy(tx, actor, 'settle', 'fs_settlement', ins.id, { period, fuel: f.fuel, commission });
    return r.payout;
  });
}

export async function sellCard(actor: Actor, input: Record<string, unknown>) {
  const customer = str(input, 'customer', { required: true, label: 'Kund', max: 200 }); const washes = int(input, 'washes', 'Antal tvättar');
  if (washes < 2 || washes > 100) throw new ValidationError('Ange antal tvättar (2–100)'); const gross = amt(input, 'gross', 'priset inklusive moms'); const d = past(input, 'sold_on', 'Såld'); const bank = bankOf(input);
  return sql.begin(async (tx) => {
    const r = cardLines(gross, bank);
    const [ins] = await tx<{ id: number }[]>`INSERT INTO fs_cards (company_id, customer, washes, gross, net, sold_on) VALUES (${actor.companyId}, ${customer}, ${washes}, ${gross}, ${r.net}, ${d}) RETURNING id`;
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `Tvättkort ${washes} tvättar: ${customer}`, lines: fromSigned(r.lines), sourceType: 'fuel_card', sourceId: ins.id });
    await tx`UPDATE fs_cards SET voucher_id = ${v.id} WHERE id = ${ins.id}`;
    await auditBy(tx, actor, 'sell_card', 'fs_card', ins.id, { washes, gross });
    return r.vat;
  });
}

export async function useWash(actor: Actor, id: number, input: Record<string, unknown>) {
  const d = past(input, 'date', 'Datum');
  return sql.begin(async (tx) => {
    const [c] = await tx<Card[]>`SELECT ${CCOLS} FROM fs_cards WHERE id = ${id} AND company_id = ${actor.companyId} FOR UPDATE`;
    if (!c) throw new NotFoundError('Tvättkortet finns inte'); if (c.used >= c.washes) throw new ConflictError('Tvättkortet är förbrukat'); if (d < c.sold_on) throw new ValidationError('Tvätt före köpet');
    const value = washValue(c.net, c.washes, c.used); const l = recognizeLines(value); await ensure(tx, actor.companyId, l);
    await createVoucher(tx, { actor, date: d, description: `Tvätt ${c.used + 1} av ${c.washes}: ${c.customer}`, lines: fromSigned(l), sourceType: 'fuel_wash', sourceId: id });
    await tx`UPDATE fs_cards SET used = used + 1, recognized = recognized + ${value} WHERE id = ${id}`;
    await auditBy(tx, actor, 'wash', 'fs_card', id, { value });
    return c.washes - c.used - 1;
  });
}

export async function addPump(actor: Actor, input: Record<string, unknown>) {
  const name = str(input, 'name', { required: true, label: 'Pump', max: 100 }); const reading = litersOf(input, 'reading', 'mätarställning'); const d = past(input, 'day', 'Avläst');
  const [ins] = await sql<{ id: number }[]>`INSERT INTO fs_pumps (company_id, name, reading, read_on) VALUES (${actor.companyId}, ${name}, ${reading}, ${d}) ON CONFLICT (company_id, name) DO NOTHING RETURNING id`;
  if (!ins) throw new ConflictError(`Det finns redan en pump som heter ${name}`);
  await auditBy(sql, actor, 'add_pump', 'fs_pump', ins.id, { reading });
  return name;
}

/** Mätaravläsning: litern sedan förra avläsningen jämförs med kassans rapporterade liter per månad */
export async function read(actor: Actor, id: number, input: Record<string, unknown>) {
  const reading = litersOf(input, 'reading', 'mätarställning'); const d = past(input, 'day', 'Avläst');
  return sql.begin(async (tx) => {
    const [p] = await tx<{ name: string; reading: number; read_on: string }[]>`SELECT name, reading::float8 AS reading, to_char(read_on,'YYYY-MM-DD') AS read_on FROM fs_pumps WHERE id = ${id} AND company_id = ${actor.companyId} FOR UPDATE`;
    if (!p) throw new NotFoundError('Pumpen finns inte'); if (d < p.read_on) throw new ValidationError(`Senaste avläsningen är ${p.read_on}`);
    if (reading < p.reading) throw new ValidationError(`Mätaren stod på ${lit(p.reading)} vid förra avläsningen`);
    const liters = Math.round((reading - p.reading) * 10) / 10;
    await tx`INSERT INTO fs_readings (company_id, pump_id, day, reading, liters) VALUES (${actor.companyId}, ${id}, ${d}, ${reading}, ${liters})`;
    await tx`UPDATE fs_pumps SET reading = ${reading}, read_on = ${d} WHERE id = ${id}`;
    await auditBy(tx, actor, 'read', 'fs_pump', id, { reading, liters });
    return liters;
  });
}

/** Att göra: avslutade månader med drivmedelsförsäljning som inte avräknats med oljebolaget */
export async function todoCount(companyId: number) { const m = ym(today()); return (await openMonths(sql, companyId)).filter((o) => o.month < m).length; }
