import 'server-only';
import { sql } from '@/lib/db';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors';
import { auditBy } from '@/lib/server/audit';
import { parseAmount } from '@/lib/money';
import { housingValue, mealRates, mealValue } from '@/lib/pay-benefits';
import { addExtraToRun, draftRuns, paidByRef } from './pay-extras';
import { date, int, str } from './input';
import type { Actor } from './actor';

export const isMonth = (m: string) => /^\d{4}-(0[1-9]|1[0-2])$/.test(m);

export async function overview(companyId: number, month: string) {
  const year = Number(month.slice(0, 4));
  const [emps, meals, housing, paidMeal, paidHousing, runs] = await Promise.all([
    sql<{ id: number; name: string }[]>`SELECT id, first_name || ' ' || last_name AS name FROM employees WHERE company_id = ${companyId} AND active ORDER BY last_name, first_name`,
    sql<{ employee_id: number; full_days: number; lunches: number; breakfasts: number; own_payment: number; note: string }[]>`SELECT employee_id, full_days, lunches, breakfasts, own_payment::float8 AS own_payment, note
      FROM meal_benefits WHERE company_id = ${companyId} AND month = ${month}`,
    sql<{ id: number; employee_id: number; description: string; monthly_value: number; own_payment: number; from: string; to: string | null }[]>`SELECT id, employee_id, description, monthly_value::float8 AS monthly_value,
      own_payment::float8 AS own_payment, to_char(valid_from,'YYYY-MM-DD') AS from, to_char(valid_to,'YYYY-MM-DD') AS to FROM housing_benefits WHERE company_id = ${companyId} ORDER BY valid_from DESC, id DESC`,
    paidByRef(companyId, 'meal'),
    paidByRef(companyId, 'housing'),
    draftRuns(companyId),
  ]);
  const rows = emps.map((e) => {
    const m = meals.find((x) => x.employee_id === e.id);
    const meal = m ? mealValue({ fullDays: m.full_days, lunches: m.lunches, breakfasts: m.breakfasts, ownPayment: m.own_payment }, year) : { gross: 0, value: 0 };
    const homes = housing.filter((h) => h.employee_id === e.id).map((h) => ({ ...h, value: housingValue({ monthlyValue: h.monthly_value, ownPayment: h.own_payment, from: h.from, to: h.to }, month), onPayroll: paidHousing.get(`${h.id}:${month}`)?.amount ?? 0 }))
      .filter((h) => h.value > 0);
    const mealOn = paidMeal.get(`${e.id}:${month}`)?.amount ?? 0;
    const housingVal = homes.reduce((a, h) => a + h.value, 0);
    const housingOn = homes.reduce((a, h) => a + h.onPayroll, 0);
    return { ...e, meals: m ?? null, meal, homes, housingValue: housingVal, onPayroll: mealOn + housingOn, toAdd: Math.max(0, meal.value - mealOn) + Math.max(0, housingVal - housingOn) };
  });
  return { month, rates: mealRates(year), rows, housing: housing.map((h) => ({ ...h, employee: emps.find((e) => e.id === h.employee_id)?.name ?? '' })), runs };
}

export async function saveMeals(actor: Actor, month: string, employeeId: number, input: Record<string, unknown>) {
  if (!isMonth(month)) throw new ValidationError('Ogiltig månad');
  const n = (k: string, max: number, label: string) => { const v = str(input, k); if (!v) return 0; const x = Number(v); if (!Number.isInteger(x) || x < 0 || x > max) throw new ValidationError(`${label}: ange 0–${max}`); return x; };
  const fullDays = n('full_days', 31, 'Helt fri kost'), lunches = n('lunches', 62, 'Luncher/middagar'), breakfasts = n('breakfasts', 31, 'Frukostar');
  const own = str(input, 'own_payment') ? parseAmount(str(input, 'own_payment')) : 0;
  if (own == null || own < 0) throw new ValidationError('Egen betalning: ogiltigt belopp');
  const [e] = await sql`SELECT 1 FROM employees WHERE id = ${employeeId} AND company_id = ${actor.companyId}`;
  if (!e) throw new NotFoundError('Den anställda');
  await sql`INSERT INTO meal_benefits (company_id, employee_id, month, full_days, lunches, breakfasts, own_payment, note)
    VALUES (${actor.companyId}, ${employeeId}, ${month}, ${fullDays}, ${lunches}, ${breakfasts}, ${own}, ${str(input, 'note', { max: 300 })})
    ON CONFLICT (employee_id, month) DO UPDATE SET full_days = EXCLUDED.full_days, lunches = EXCLUDED.lunches, breakfasts = EXCLUDED.breakfasts, own_payment = EXCLUDED.own_payment, note = EXCLUDED.note`;
  await auditBy(sql, actor, 'save', 'meal_benefit', employeeId, { month, fullDays, lunches, breakfasts });
}

export async function addHousing(actor: Actor, input: Record<string, unknown>) {
  const employeeId = int(input, 'employee_id', 'Anställd');
  const value = parseAmount(str(input, 'monthly_value'));
  if (value == null || value <= 0) throw new ValidationError('Ange marknadshyran per månad');
  const own = str(input, 'own_payment') ? parseAmount(str(input, 'own_payment')) : 0;
  if (own == null || own < 0) throw new ValidationError('Hyra som den anställda betalar: ogiltigt belopp');
  const from = date(input, 'valid_from', 'Från');
  const to = date(input, 'valid_to', 'Till', false) || null;
  if (to && to < from) throw new ValidationError('Slutdatum före startdatum');
  const [e] = await sql`SELECT 1 FROM employees WHERE id = ${employeeId} AND company_id = ${actor.companyId}`;
  if (!e) throw new NotFoundError('Den anställda');
  const [h] = await sql<{ id: number }[]>`INSERT INTO housing_benefits (company_id, employee_id, description, monthly_value, own_payment, valid_from, valid_to)
    VALUES (${actor.companyId}, ${employeeId}, ${str(input, 'description', { required: true, label: 'Bostad', max: 200 })}, ${value}, ${own}, ${from}, ${to}) RETURNING id`;
  await auditBy(sql, actor, 'create', 'housing_benefit', h.id, { value });
}

/** Lägger månadens kost- och bostadsförmån på lönekörningen (det som inte redan lagts) */
export async function addToRun(actor: Actor, employeeId: number, month: string, input: Record<string, unknown>) {
  if (!isMonth(month)) throw new ValidationError('Ogiltig månad');
  const runId = int(input, 'run_id', 'Lönekörning');
  const o = await overview(actor.companyId, month);
  const r = o.rows.find((x) => x.id === employeeId);
  if (!r) throw new NotFoundError('Den anställda');
  if (r.toAdd <= 0) throw new ConflictError('Förmånen är redan lagd på lönen');
  let added = 0;
  const mealOn = r.onPayroll - r.homes.reduce((a, h) => a + h.onPayroll, 0);
  if (r.meal.value - mealOn > 0) added += await addExtraToRun(actor.companyId, { kind: 'meal', ref: `${employeeId}:${month}`, employeeId, runId, cap: r.meal.value,
    item: { type: 'benefit', description: `Kostförmån ${month}`, amount: r.meal.value - mealOn } });
  for (const h of r.homes) if (h.value - h.onPayroll > 0) added += await addExtraToRun(actor.companyId, { kind: 'housing', ref: `${h.id}:${month}`, employeeId, runId, cap: h.value,
    item: { type: 'benefit', description: `Bostadsförmån ${month} – ${h.description}`.slice(0, 200), amount: h.value - h.onPayroll } });
  await auditBy(sql, actor, 'meal_benefit', 'payroll_run', runId, { employee_id: employeeId, month, amount: added });
  return added;
}
