import 'server-only';
import { sql } from '@/lib/db';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors';
import { auditBy } from '@/lib/server/audit';
import { createVoucher } from '@/lib/server/ledger';
import { fromSigned } from '@/lib/ledger-lines';
import { parseAmount } from '@/lib/money';
import { today } from '@/lib/format';
import { OCEAN_DAYS, SUPPORT_ACCOUNT, monthDays, oceanDays, support, yearDeduction, type Area, type Flag, type Period } from '@/lib/seafarers';
import { bool, date, int, str } from './input';
import type { Actor } from './actor';

const monthOk = (m: string) => /^\d{4}-(0[1-9]|1[0-2])$/.test(m);
type Vessel = { id: number; name: string; call_sign: string; flag: Flag; area: Area; ocean: boolean };

export async function overview(companyId: number, month: string) {
  if (!monthOk(month)) throw new ValidationError('Ogiltig månad');
  const year = Number(month.slice(0, 4));
  const [vessels, periods, emps, sup] = await Promise.all([
    sql<Vessel[]>`SELECT id, name, call_sign, flag, area, ocean FROM vessels WHERE company_id = ${companyId} ORDER BY name`,
    sql<{ id: number; employee_id: number; employee: string; vessel_id: number; from_on: string; to_on: string }[]>`
      SELECT p.id, p.employee_id, e.first_name || ' ' || e.last_name AS employee, p.vessel_id, to_char(p.from_on,'YYYY-MM-DD') AS from_on, to_char(p.to_on,'YYYY-MM-DD') AS to_on
      FROM sea_periods p JOIN employees e ON e.id = p.employee_id WHERE p.company_id = ${companyId} ORDER BY p.from_on DESC`,
    sql<{ id: number; name: string }[]>`SELECT id, first_name || ' ' || last_name AS name FROM employees WHERE company_id = ${companyId} AND active ORDER BY last_name, first_name`,
    sql<{ vessel_id: number; period: string; tax: number; fees: number; applied_on: string | null; paid_on: string | null; voucher_id: number | null }[]>`
      SELECT vessel_id, period, tax::float8 AS tax, fees::float8 AS fees, to_char(applied_on,'YYYY-MM-DD') AS applied_on, to_char(paid_on,'YYYY-MM-DD') AS paid_on, voucher_id
      FROM sea_support WHERE company_id = ${companyId} ORDER BY period DESC`,
  ]);
  const toP = (r: { vessel_id: number; from_on: string; to_on: string }): Period => { const v = vessels.find((x) => x.id === r.vessel_id)!; return { from: r.from_on, to: r.to_on, flag: v.flag, area: v.area, ocean: v.ocean }; };
  const byEmp = new Map<number, { employee_id: number; name: string; periods: Period[] }>();
  for (const p of periods) { const e = byEmp.get(p.employee_id) ?? { employee_id: p.employee_id, name: p.employee, periods: [] }; e.periods.push(toP(p)); byEmp.set(p.employee_id, e); }
  const end = month === today().slice(0, 7) ? today() : new Date(Date.UTC(year, Number(month.slice(5)), 0)).toISOString().slice(0, 10);
  const seafarers = [...byEmp.values()].map((e) => {
    const y = yearDeduction(e.periods, year), md = monthDays(e.periods, month), od = oceanDays(e.periods, end);
    const hasOcean = e.periods.some((p) => p.flag === 'other' && p.ocean);
    return { employee_id: e.employee_id, name: e.name, ...y, month: md, oceanDays: od, ocean: hasOcean ? (od >= OCEAN_DAYS ? 'tax_free' : 'not_yet') : null };
  });
  return { vessels: [...vessels], periods: periods.map((p) => ({ ...p, vessel: vessels.find((v) => v.id === p.vessel_id)?.name ?? '' })), employees: [...emps], seafarers,
    support: sup.map((s) => ({ ...s, vessel: vessels.find((v) => v.id === s.vessel_id)?.name ?? '', amount: support(s) })) };
}

export async function addVessel(actor: Actor, input: Record<string, unknown>) {
  const name = str(input, 'name', { required: true, label: 'Fartyg', max: 100 });
  const flag = str(input, 'flag'), area = str(input, 'area');
  if (!['SE', 'EES', 'other'].includes(flag)) throw new ValidationError('Välj flagg');
  if (!['near', 'far'].includes(area)) throw new ValidationError('Välj fartområde');
  const [r] = await sql<{ id: number }[]>`INSERT INTO vessels (company_id, name, call_sign, flag, area, ocean) VALUES (${actor.companyId}, ${name}, ${str(input, 'call_sign', { max: 20 }).toUpperCase()}, ${flag}, ${area}, ${bool(input, 'ocean')}) RETURNING id`;
  await auditBy(sql, actor, 'create', 'vessel', r.id, { name, flag, area });
}

export async function addPeriod(actor: Actor, input: Record<string, unknown>) {
  const employeeId = int(input, 'employee_id', 'Sjöman'), vesselId = int(input, 'vessel_id', 'Fartyg');
  const from = date(input, 'from_on', 'Från'), to = date(input, 'to_on', 'Till');
  if (to < from) throw new ValidationError('Slutdatum före startdatum');
  await sql.begin(async (tx) => {
    const [e] = await tx`SELECT 1 FROM employees WHERE id = ${employeeId} AND company_id = ${actor.companyId} FOR UPDATE`;
    if (!e) throw new NotFoundError('Sjömannen');
    const [v] = await tx`SELECT 1 FROM vessels WHERE id = ${vesselId} AND company_id = ${actor.companyId}`;
    if (!v) throw new NotFoundError('Fartyget');
    const [o] = await tx`SELECT 1 FROM sea_periods WHERE company_id = ${actor.companyId} AND employee_id = ${employeeId} AND from_on <= ${to} AND to_on >= ${from}`;
    if (o) throw new ConflictError('Perioden överlappar en annan period ombord för samma sjöman');
    const [r] = await tx<{ id: number }[]>`INSERT INTO sea_periods (company_id, employee_id, vessel_id, from_on, to_on) VALUES (${actor.companyId}, ${employeeId}, ${vesselId}, ${from}, ${to}) RETURNING id`;
    await auditBy(tx, actor, 'create', 'sea_period', r.id, { employeeId, vesselId, from, to });
  });
}

export async function saveSupport(actor: Actor, vesselId: number, input: Record<string, unknown>) {
  const period = str(input, 'period');
  if (!monthOk(period)) throw new ValidationError('Ogiltig månad');
  const tax = parseAmount(str(input, 'tax') || '0'), fees = parseAmount(str(input, 'fees') || '0');
  if (tax == null || fees == null || tax < 0 || fees < 0 || !(tax + fees)) throw new ValidationError('Ange skatteavdrag och arbetsgivaravgifter för sjöinkomsten');
  const [v] = await sql<{ flag: Flag }[]>`SELECT flag FROM vessels WHERE id = ${vesselId} AND company_id = ${actor.companyId}`;
  if (!v) throw new NotFoundError('Fartyget');
  if (v.flag === 'other') throw new ValidationError('Sjöfartsstöd ges bara för fartyg registrerade i Sverige eller annat EES-land');
  const r = await sql`INSERT INTO sea_support (company_id, vessel_id, period, tax, fees) VALUES (${actor.companyId}, ${vesselId}, ${period}, ${tax}, ${fees})
    ON CONFLICT (company_id, vessel_id, period) DO UPDATE SET tax = EXCLUDED.tax, fees = EXCLUDED.fees WHERE sea_support.applied_on IS NULL RETURNING period`;
  if (!r.length) throw new ConflictError('Stödet för månaden är redan sökt');
  await auditBy(sql, actor, 'sea_support', 'vessel', vesselId, { period, tax, fees });
  return support({ tax, fees });
}

export async function markApplied(actor: Actor, vesselId: number, period: string, input: Record<string, unknown>) {
  if (!monthOk(period)) throw new ValidationError('Ogiltig månad');
  const d = date(input, 'applied_on', 'Sökt');
  const r = await sql`UPDATE sea_support SET applied_on = ${d} WHERE company_id = ${actor.companyId} AND vessel_id = ${vesselId} AND period = ${period} AND applied_on IS NULL RETURNING period`;
  if (!r.length) throw new ConflictError('Stödet finns inte eller är redan sökt');
  await auditBy(sql, actor, 'sea_support_applied', 'vessel', vesselId, { period });
}

/** Utbetalt sjöfartsstöd bokförs som bidrag för personal */
export async function markPaid(actor: Actor, vesselId: number, period: string, input: Record<string, unknown>) {
  if (!monthOk(period)) throw new ValidationError('Ogiltig månad');
  const d = date(input, 'paid_on', 'Utbetalt');
  const bank = int(input, 'bank_account', 'Bankkonto');
  if (bank < 1900 || bank > 1999) throw new ValidationError('Välj ett bankkonto (19xx)');
  return sql.begin(async (tx) => {
    const [s] = await tx<{ tax: number; fees: number; applied_on: string | null; paid_on: string | null; name: string }[]>`
      SELECT s.tax::float8 AS tax, s.fees::float8 AS fees, s.applied_on, s.paid_on, v.name FROM sea_support s JOIN vessels v ON v.id = s.vessel_id
      WHERE s.company_id = ${actor.companyId} AND s.vessel_id = ${vesselId} AND s.period = ${period} FOR UPDATE OF s`;
    if (!s) throw new NotFoundError('Stödet');
    if (!s.applied_on) throw new ValidationError('Markera först att stödet är sökt');
    if (s.paid_on) throw new ConflictError('Stödet är redan utbetalt');
    const amount = support(s);
    await tx`INSERT INTO accounts (company_id, number, name) VALUES (${actor.companyId}, ${SUPPORT_ACCOUNT}, 'Erhållna bidrag för personal') ON CONFLICT DO NOTHING`;
    const v = await createVoucher(tx, { actor, date: d, description: `Sjöfartsstöd ${s.name} ${period}`, lines: fromSigned([{ account: bank, amount }, { account: SUPPORT_ACCOUNT, amount: -amount }]), sourceType: 'sea_support', sourceId: vesselId });
    await tx`UPDATE sea_support SET paid_on = ${d}, voucher_id = ${v.id} WHERE company_id = ${actor.companyId} AND vessel_id = ${vesselId} AND period = ${period}`;
    await auditBy(tx, actor, 'sea_support_paid', 'vessel', vesselId, { period, amount });
    return amount;
  });
}

/** Att göra: sparat sjöfartsstöd som inte sökts */
export async function todoCount(companyId: number) {
  const [{ n }] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM sea_support WHERE company_id = ${companyId} AND applied_on IS NULL`;
  return n;
}
