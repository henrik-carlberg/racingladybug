import 'server-only';
import { sql } from '@/lib/db';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors';
import { auditBy } from '@/lib/server/audit';
import { parseAmount } from '@/lib/money';
import { CHARGING_TAXABLE_FROM, chargingBenefit, parkingBenefit } from '@/lib/pay-benefits';
import { addExtraToRun, draftRuns, paidByRef } from './pay-extras';
import { bool, date, int, optInt, str } from './input';
import type { Actor } from './actor';

export async function overview(companyId: number, month: string) {
  const [spaces, emps, sessions, paidP, paidC, runs] = await Promise.all([
    sql<{ id: number; label: string; market_value: number; employee_id: number | null; business_need: boolean; own_payment: number }[]>`SELECT id, label, market_value::float8 AS market_value, employee_id, business_need, own_payment::float8 AS own_payment
      FROM parking_spaces WHERE company_id = ${companyId} ORDER BY label`,
    sql<{ id: number; name: string }[]>`SELECT id, first_name || ' ' || last_name AS name FROM employees WHERE company_id = ${companyId} AND active ORDER BY last_name, first_name`,
    sql<{ id: number; employee_id: number; charged_on: string; kwh: number; price_per_kwh: number }[]>`SELECT id, employee_id, to_char(charged_on,'YYYY-MM-DD') AS charged_on, kwh::float8 AS kwh, price_per_kwh::float8 AS price_per_kwh
      FROM charging_sessions WHERE company_id = ${companyId} AND to_char(charged_on,'YYYY-MM') = ${month} ORDER BY charged_on, id`,
    paidByRef(companyId, 'parking'),
    paidByRef(companyId, 'charging'),
    draftRuns(companyId),
  ]);
  const name = (eid: number | null) => emps.find((e) => e.id === eid)?.name ?? '';
  const sp = spaces.map((s) => {
    const benefit = s.employee_id ? parkingBenefit({ marketValue: s.market_value, ownPayment: s.own_payment, businessNeed: s.business_need }) : 0;
    const onPayroll = paidP.get(`${s.id}:${month}`)?.amount ?? 0;
    return { ...s, employee: name(s.employee_id), benefit, onPayroll, toAdd: Math.max(0, benefit - onPayroll) };
  });
  const byEmp = [...new Set(sessions.map((s) => s.employee_id))].map((eid) => {
    const c = chargingBenefit(sessions.filter((s) => s.employee_id === eid).map((s) => ({ chargedOn: s.charged_on, kwh: s.kwh, pricePerKwh: s.price_per_kwh })), month);
    const onPayroll = paidC.get(`${eid}:${month}`)?.amount ?? 0;
    return { employee_id: eid, employee: name(eid), ...c, sessions: sessions.filter((s) => s.employee_id === eid).length, onPayroll, toAdd: Math.max(0, c.value - onPayroll) };
  });
  return { month, taxableFrom: CHARGING_TAXABLE_FROM, spaces: sp, charging: byEmp, employees: emps, runs, total: sp.reduce((a, s) => a + s.benefit, 0) + byEmp.reduce((a, c) => a + c.value, 0) };
}

export async function addSpace(actor: Actor, input: Record<string, unknown>) {
  const value = parseAmount(str(input, 'market_value'));
  if (value == null || value < 0) throw new ValidationError('Ange marknadsvärdet per månad');
  const label = str(input, 'label', { required: true, label: 'Plats', max: 100 });
  const r = await sql<{ id: number }[]>`INSERT INTO parking_spaces (company_id, label, market_value) VALUES (${actor.companyId}, ${label}, ${value}) ON CONFLICT (company_id, label) DO NOTHING RETURNING id`;
  if (!r.length) throw new ConflictError('Det finns redan en plats med det namnet');
  await auditBy(sql, actor, 'create', 'parking_space', r[0].id, { value });
}

export async function assignSpace(actor: Actor, spaceId: number, input: Record<string, unknown>) {
  const employeeId = optInt(input, 'employee_id', 'Anställd');
  if (employeeId != null) {
    const [e] = await sql`SELECT 1 FROM employees WHERE id = ${employeeId} AND company_id = ${actor.companyId}`;
    if (!e) throw new NotFoundError('Den anställda');
  }
  const own = str(input, 'own_payment') ? parseAmount(str(input, 'own_payment')) : 0;
  if (own == null || own < 0) throw new ValidationError('Egen betalning: ogiltigt belopp');
  const r = await sql`UPDATE parking_spaces SET employee_id = ${employeeId}, business_need = ${bool(input, 'business_need')}, own_payment = ${own}
    WHERE id = ${spaceId} AND company_id = ${actor.companyId} RETURNING id`;
  if (!r.length) throw new NotFoundError('Platsen');
  await auditBy(sql, actor, 'assign', 'parking_space', spaceId, { employeeId });
}

export async function addCharging(actor: Actor, input: Record<string, unknown>) {
  const employeeId = int(input, 'employee_id', 'Anställd');
  const on = date(input, 'charged_on', 'Datum');
  const kwh = Number(str(input, 'kwh').replace(',', '.'));
  if (!Number.isFinite(kwh) || kwh <= 0 || kwh > 10000) throw new ValidationError('Ange laddad energi i kWh');
  const price = parseAmount(str(input, 'price_per_kwh'));
  if (price == null || price < 0) throw new ValidationError('Ange elpriset per kWh');
  const [e] = await sql`SELECT 1 FROM employees WHERE id = ${employeeId} AND company_id = ${actor.companyId}`;
  if (!e) throw new NotFoundError('Den anställda');
  const [c] = await sql<{ id: number }[]>`INSERT INTO charging_sessions (company_id, employee_id, charged_on, kwh, price_per_kwh) VALUES (${actor.companyId}, ${employeeId}, ${on}, ${kwh}, ${price}) RETURNING id`;
  await auditBy(sql, actor, 'create', 'charging_session', c.id, { kwh });
}

export async function parkingToRun(actor: Actor, spaceId: number, month: string, input: Record<string, unknown>) {
  const runId = int(input, 'run_id', 'Lönekörning');
  const o = await overview(actor.companyId, month);
  const s = o.spaces.find((x) => x.id === spaceId);
  if (!s || !s.employee_id) throw new NotFoundError('Platsen');
  if (s.toAdd <= 0) throw new ConflictError(s.benefit > 0 ? 'Förmånen är redan lagd på lönen' : 'Platsen ger ingen förmån');
  await addExtraToRun(actor.companyId, { kind: 'parking', ref: `${spaceId}:${month}`, employeeId: s.employee_id, runId, cap: s.benefit,
    item: { type: 'benefit', description: `Parkering ${month} (${s.label})`.slice(0, 200), amount: s.toAdd } });
  await auditBy(sql, actor, 'parking_benefit', 'payroll_run', runId, { space_id: spaceId, month });
}

export async function chargingToRun(actor: Actor, employeeId: number, month: string, input: Record<string, unknown>) {
  const runId = int(input, 'run_id', 'Lönekörning');
  const o = await overview(actor.companyId, month);
  const c = o.charging.find((x) => x.employee_id === employeeId);
  if (!c) throw new NotFoundError('Laddningen');
  if (c.toAdd <= 0) throw new ConflictError(c.value > 0 ? 'Förmånen är redan lagd på lönen' : 'Laddningen är skattefri');
  await addExtraToRun(actor.companyId, { kind: 'charging', ref: `${employeeId}:${month}`, employeeId, runId, cap: c.value,
    item: { type: 'benefit', description: `Laddning av elbil ${month} (${c.kwh} kWh)`, amount: c.toAdd } });
  await auditBy(sql, actor, 'charging_benefit', 'payroll_run', runId, { employee_id: employeeId, month });
}
