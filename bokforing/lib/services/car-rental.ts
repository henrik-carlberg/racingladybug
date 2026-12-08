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
import { ACCOUNTS, depositLines, insurerPaidLines, rentalDays, settle, utilization } from '@/lib/car-rental';

const NAMES: Record<number, string> = { [ACCOUNTS.rental]: 'Biluthyrning, 25 % moms', [ACCOUNTS.fuel]: 'Tankning, 25 % moms', [ACCOUNTS.damage]: 'Skadeersättning från hyresgäst (utanför momsen)',
  [ACCOUNTS.deposit]: 'Depositioner från hyresgäster', [ACCOUNTS.insurer]: 'Fordringar på försäkringsbolag', [ACCOUNTS.insurance]: 'Försäkringsersättningar',
  [ACCOUNTS.vat25]: 'Utgående moms 25 %', [ACCOUNTS.receivable]: 'Kundfordringar' };
const ensure = async (tx: Tx, companyId: number, lines: { account: number }[]) => { for (const l of lines) if (NAMES[l.account]) await tx`INSERT INTO accounts (company_id, number, name) VALUES (${companyId}, ${l.account}, ${NAMES[l.account]}) ON CONFLICT DO NOTHING`; };
const bankOf = (input: Record<string, unknown>) => { const b = int(input, 'bank_account', 'Bankkonto'); if (b < 1900 || b > 1999) throw new ValidationError('Välj ett bankkonto (19xx)'); return b; };
const amt = (input: Record<string, unknown>, k: string, label: string, required = true) => { const s = str(input, k); if (!s) { if (required) throw new ValidationError(`Ange ${label}`); return 0; } const a = parseAmount(s); if (a == null || a < 0 || (required && a === 0)) throw new ValidationError(`Ogiltigt belopp: ${label}`); return a; };
const past = (input: Record<string, unknown>, k: string, label: string) => { const d = date(input, k, label); if (d > today()) throw new ValidationError('Datum framåt i tiden'); return d; };
const normReg = (s: string) => s.toUpperCase().replace(/[\s-]/g, '');

type R = { id: number; car_id: number; regno: string; customer: string; starts_on: string; ends_on: string; deposit: number; returned_on: string | null; km: number | null; rental_net: number; fuel_net: number;
  damage: number; insurer: string | null; insurer_due: number; insurer_paid_on: string | null };
const R_ = sql`r.id, r.car_id, c.regno, r.customer, to_char(r.starts_on,'YYYY-MM-DD') AS starts_on, to_char(r.ends_on,'YYYY-MM-DD') AS ends_on, r.deposit::float8 AS deposit,
  to_char(r.returned_on,'YYYY-MM-DD') AS returned_on, r.km, r.rental_net::float8 AS rental_net, r.fuel_net::float8 AS fuel_net, r.damage::float8 AS damage, r.insurer, r.insurer_due::float8 AS insurer_due,
  to_char(r.insurer_paid_on,'YYYY-MM-DD') AS insurer_paid_on`;

export async function overview(companyId: number) {
  const t = today(), from = addDays(t, -90);
  const [cars, rentals] = await Promise.all([
    sql<{ id: number; regno: string; model: string; day_rate: number; km_rate: number; free_km: number; active: boolean; rented: number; revenue: number }[]>`SELECT c.id, c.regno, c.model, c.day_rate::float8 AS day_rate,
      c.km_rate::float8 AS km_rate, c.free_km, c.active,
      (SELECT coalesce(sum(greatest(0, least(coalesce(r.returned_on, ${t}::date), ${t}::date) - greatest(r.starts_on, ${from}::date))),0) FROM rn_rentals r WHERE r.car_id = c.id AND r.starts_on <= ${t} AND coalesce(r.returned_on, ${t}::date) >= ${from})::int AS rented,
      (SELECT coalesce(sum(rental_net),0) FROM rn_rentals r WHERE r.car_id = c.id AND r.returned_on > ${addDays(t, -365)})::float8 AS revenue
      FROM rn_cars c WHERE c.company_id = ${companyId} ORDER BY c.regno`,
    sql<R[]>`SELECT ${R_} FROM rn_rentals r JOIN rn_cars c ON c.id = r.car_id WHERE r.company_id = ${companyId} AND (r.returned_on IS NULL OR r.returned_on >= ${addDays(t, -60)} OR (r.insurer_due > 0 AND r.insurer_paid_on IS NULL))
      ORDER BY (r.returned_on IS NULL) DESC, r.starts_on DESC, r.id DESC LIMIT 200`,
  ]);
  return { cars: cars.map((c) => ({ ...c, util: utilization(c.rented, 90) })), rentals: rentals.map((r) => ({ ...r, overdue: !r.returned_on && r.ends_on < t, open: r.insurer_due > 0 && !r.insurer_paid_on })) };
}

export async function saveCar(actor: Actor, input: Record<string, unknown>) {
  const regno = normReg(str(input, 'regno', { required: true, label: 'Registreringsnummer', max: 20 })); if (!/^[A-Z0-9]{2,10}$/.test(regno)) throw new ValidationError('Ogiltigt registreringsnummer');
  const model = str(input, 'model', { required: true, label: 'Modell', max: 100 }); const dayRate = amt(input, 'day_rate', 'dygnspriset exklusive moms');
  const kmRate = amt(input, 'km_rate', 'priset per extra kilometer', false); const free = optInt(input, 'free_km', 'Fria km per dygn') ?? 0; if (free < 0 || free > 10000) throw new ValidationError('Ogiltigt antal fria kilometer');
  const [r] = await sql<{ id: number }[]>`INSERT INTO rn_cars (company_id, regno, model, day_rate, km_rate, free_km) VALUES (${actor.companyId}, ${regno}, ${model}, ${dayRate}, ${kmRate}, ${free})
    ON CONFLICT (company_id, regno) DO UPDATE SET model = EXCLUDED.model, day_rate = EXCLUDED.day_rate, km_rate = EXCLUDED.km_rate, free_km = EXCLUDED.free_km RETURNING id`;
  await auditBy(sql, actor, 'save', 'rn_car', r.id, { regno });
  return regno;
}

/** Ny hyra: bilen får inte vara uthyrd under perioden; depositionen bokas som skuld */
export async function startRental(actor: Actor, input: Record<string, unknown>) {
  const carId = int(input, 'car_id', 'Bil'); const customer = str(input, 'customer', { required: true, label: 'Kund', max: 200 });
  const from = past(input, 'starts_on', 'Startdatum'); const to = date(input, 'ends_on', 'Återlämning'); if (to < from) throw new ValidationError('Återlämning före start');
  const deposit = amt(input, 'deposit', 'depositionen', false); const bank = deposit ? bankOf(input) : 1930;
  return sql.begin(async (tx) => {
    const [c] = await tx<{ regno: string; active: boolean }[]>`SELECT regno, active FROM rn_cars WHERE id = ${carId} AND company_id = ${actor.companyId} FOR UPDATE`;
    if (!c) throw new NotFoundError('Bilen'); if (!c.active) throw new ConflictError('Bilen är inte uthyrningsbar');
    const [busy] = await tx`SELECT 1 FROM rn_rentals WHERE car_id = ${carId} AND company_id = ${actor.companyId} AND starts_on <= ${to}
      AND CASE WHEN returned_on IS NULL THEN greatest(ends_on, ${today()}::date) >= ${from} ELSE returned_on > ${from} END`;
    if (busy) throw new ConflictError(`${c.regno} är redan uthyrd under perioden`);
    const [ins] = await tx<{ id: number }[]>`INSERT INTO rn_rentals (company_id, car_id, customer, starts_on, ends_on, deposit) VALUES (${actor.companyId}, ${carId}, ${customer}, ${from}, ${to}, ${deposit}) RETURNING id`;
    if (deposit) { const lines = depositLines(deposit, bank); await ensure(tx, actor.companyId, lines);
      await createVoucher(tx, { actor, date: from, description: `Deposition ${c.regno}: ${customer}`, lines: fromSigned(lines), sourceType: 'rental_deposit', sourceId: ins.id }); }
    await auditBy(tx, actor, 'start', 'rn_rental', ins.id, { deposit });
    return c.regno;
  });
}

/** Återlämning: hyran räknas fram, depositionen avräknas och en eventuell skada delas mellan kund och försäkringsbolag */
export async function returnCar(actor: Actor, id: number, input: Record<string, unknown>) {
  const d = past(input, 'returned_on', 'Återlämnad'); const km = int(input, 'km', 'Körda kilometer'); if (km < 0 || km > 100000) throw new ValidationError('Ogiltigt antal kilometer');
  const fuel = amt(input, 'fuel', 'tankning exklusive moms', false); const damage = amt(input, 'damage', 'skadans kostnad', false); const excess = amt(input, 'excess', 'självrisken', false);
  const insurer = str(input, 'insurer', { max: 200 }) || null; if (damage > excess && !insurer) throw new ValidationError('Ange försäkringsbolaget för den del av skadan som överstiger självrisken');
  const bank = bankOf(input);
  return sql.begin(async (tx) => {
    const [r] = await tx<R[]>`SELECT ${R_} FROM rn_rentals r JOIN rn_cars c ON c.id = r.car_id WHERE r.id = ${id} AND r.company_id = ${actor.companyId} FOR UPDATE OF r`;
    if (!r) throw new NotFoundError('Hyran'); if (r.returned_on) throw new ConflictError('Bilen är redan återlämnad'); if (d < r.starts_on) throw new ValidationError('Återlämning före start');
    const [c] = await tx<{ day_rate: number; km_rate: number; free_km: number }[]>`SELECT day_rate::float8 AS day_rate, km_rate::float8 AS km_rate, free_km FROM rn_cars WHERE id = ${r.car_id} AND company_id = ${actor.companyId}`;
    const [clash] = await tx<{ customer: string }[]>`SELECT customer FROM rn_rentals WHERE car_id = ${r.car_id} AND company_id = ${actor.companyId} AND id <> ${id} AND starts_on > ${r.starts_on} AND starts_on < ${d}`;
    if (clash) throw new ConflictError(`Bilen hyrdes ut till ${clash.customer} innan återlämningsdatumet – kontrollera datumet`);
    const days = rentalDays(r.starts_on, d);
    const s = settle({ days, dayRate: c.day_rate, km, freePerDay: c.free_km, kmRate: c.km_rate, fuel, damage, excess: damage ? excess : 0, deposit: r.deposit, bank });
    await ensure(tx, actor.companyId, s.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `Biluthyrning ${r.regno}: ${r.customer}, ${days} dygn${damage ? ' med skada' : ''}`, lines: fromSigned(s.lines), sourceType: 'rental_return', sourceId: id });
    await tx`UPDATE rn_rentals SET returned_on = ${d}, km = ${km}, rental_net = ${s.rental}, fuel_net = ${fuel}, damage = ${damage}, insurer = ${s.insurer ? insurer : null}, insurer_due = ${s.insurer}, voucher_id = ${v.id} WHERE id = ${id}`;
    await auditBy(tx, actor, 'return', 'rn_rental', id, { days, km, due: s.due, insurer: s.insurer });
    return { ...s, days };
  });
}

export async function insurerPaid(actor: Actor, id: number, input: Record<string, unknown>) {
  const d = past(input, 'date', 'Betaldatum'); const bank = bankOf(input);
  return sql.begin(async (tx) => {
    const [r] = await tx<R[]>`SELECT ${R_} FROM rn_rentals r JOIN rn_cars c ON c.id = r.car_id WHERE r.id = ${id} AND r.company_id = ${actor.companyId} FOR UPDATE OF r`;
    if (!r) throw new NotFoundError('Hyran'); if (!r.insurer_due || r.insurer_paid_on) throw new ConflictError('Det finns ingen obetald försäkringsdel');
    if (d < (r.returned_on ?? r.starts_on)) throw new ValidationError('Betaldatum före återlämningen');
    const lines = insurerPaidLines(r.insurer_due, bank); await ensure(tx, actor.companyId, lines);
    await createVoucher(tx, { actor, date: d, description: `Betalning från ${r.insurer}: skada ${r.regno}`, lines: fromSigned(lines), sourceType: 'rental_insurer', sourceId: id });
    await tx`UPDATE rn_rentals SET insurer_paid_on = ${d} WHERE id = ${id}`;
    await auditBy(tx, actor, 'insurer_paid', 'rn_rental', id, { amount: r.insurer_due });
    return r.insurer_due;
  });
}

/** Att göra: hyror som inte är återlämnade efter avtalat datum */
export async function todoCount(companyId: number) {
  const [r] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM rn_rentals WHERE company_id = ${companyId} AND returned_on IS NULL AND ends_on < ${today()}`;
  return r.n;
}
