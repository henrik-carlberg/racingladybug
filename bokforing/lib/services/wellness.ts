import 'server-only';
import { sql } from '@/lib/db';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors';
import { auditBy } from '@/lib/server/audit';
import { parseAmount } from '@/lib/money';
import { WELLNESS_MAX, WELLNESS_PATTERN, wellnessStatus } from '@/lib/wellness';
import { addExtraToRun, draftRuns, paidByRef } from './pay-extras';
import { date, int, str } from './input';
import type { Actor } from './actor';

export async function settings(companyId: number) {
  const [s] = await sql<{ yearly_limit: number; activities: string }[]>`SELECT yearly_limit::float8 AS yearly_limit, activities FROM wellness_settings WHERE company_id = ${companyId}`;
  return s ?? { yearly_limit: WELLNESS_MAX, activities: 'Gym, simhall, massage, yoga, gruppträning, racketsport' };
}

/** Friskvårdsutlägg från utläggsmodulen: kvitton på 7690 vars beskrivning ser ut som friskvård (inskickade eller senare) */
async function claimLines(companyId: number, year: number) {
  const rows = await sql<{ employee_id: number; amount: number; description: string }[]>`SELECT c.employee_id, l.amount::float8 AS amount, l.description
    FROM exp_lines l JOIN exp_claims c ON c.id = l.claim_id
    WHERE c.company_id = ${companyId} AND c.status IN ('submitted','approved','paid') AND l.kind = 'receipt' AND l.account = 7690
      AND l.date >= ${`${year}-01-01`}::date AND l.date <= ${`${year}-12-31`}::date`.catch(() => []);
  return rows.filter((r) => WELLNESS_PATTERN.test(r.description));
}

export async function overview(companyId: number, year: number) {
  const [s, emps, pays, lines, paid, runs] = await Promise.all([
    settings(companyId),
    sql<{ id: number; name: string }[]>`SELECT id, first_name || ' ' || last_name AS name FROM employees WHERE company_id = ${companyId} AND active ORDER BY last_name, first_name`,
    sql<{ id: number; employee_id: number; paid_on: string; amount: number; description: string }[]>`SELECT id, employee_id, to_char(paid_on,'YYYY-MM-DD') AS paid_on, amount::float8 AS amount, description
      FROM wellness_payments WHERE company_id = ${companyId} AND extract(year FROM paid_on) = ${year} ORDER BY paid_on DESC, id DESC`,
    claimLines(companyId, year),
    paidByRef(companyId, 'wellness'),
    draftRuns(companyId),
  ]);
  const rows = emps.map((e) => {
    const manual = pays.filter((p) => p.employee_id === e.id).reduce((a, p) => a + p.amount, 0);
    const claims = lines.filter((l) => l.employee_id === e.id).reduce((a, l) => a + l.amount, 0);
    const st = wellnessStatus(manual + claims, s.yearly_limit);
    const onPayroll = paid.get(`${e.id}:${year}`)?.amount ?? 0;
    return { ...e, manual, claims, total: manual + claims, ...st, onPayroll, toAdd: Math.max(0, st.benefit - onPayroll) };
  });
  return { year, settings: s, rows, payments: pays.map((p) => ({ ...p, employee: emps.find((e) => e.id === p.employee_id)?.name ?? '' })), runs };
}

export async function saveSettings(actor: Actor, input: Record<string, unknown>) {
  const limit = parseAmount(str(input, 'yearly_limit'));
  if (limit == null || limit <= 0) throw new ValidationError('Ange ett tak');
  if (limit > WELLNESS_MAX) throw new ValidationError(`Skatteverkets gräns är ${WELLNESS_MAX / 100} kr per år`);
  const activities = str(input, 'activities', { max: 1000 });
  await sql`INSERT INTO wellness_settings (company_id, yearly_limit, activities) VALUES (${actor.companyId}, ${limit}, ${activities})
    ON CONFLICT (company_id) DO UPDATE SET yearly_limit = EXCLUDED.yearly_limit, activities = EXCLUDED.activities`;
  await auditBy(sql, actor, 'save', 'wellness_settings', 0);
}

export async function addPayment(actor: Actor, input: Record<string, unknown>) {
  const employeeId = int(input, 'employee_id', 'Anställd');
  const [e] = await sql`SELECT 1 FROM employees WHERE id = ${employeeId} AND company_id = ${actor.companyId}`;
  if (!e) throw new NotFoundError('Den anställda');
  const amount = parseAmount(str(input, 'amount'));
  if (amount == null || amount <= 0) throw new ValidationError('Ange belopp');
  const paidOn = date(input, 'paid_on', 'Datum');
  const [p] = await sql<{ id: number }[]>`INSERT INTO wellness_payments (company_id, employee_id, paid_on, amount, description)
    VALUES (${actor.companyId}, ${employeeId}, ${paidOn}, ${amount}, ${str(input, 'description', { max: 300 })}) RETURNING id`;
  await auditBy(sql, actor, 'create', 'wellness_payment', p.id, { amount });
}

/** Bidraget har överstigit taket: hela bidraget blir förmån – läggs som förmånsrad på lönekörningen (det som inte redan lagts) */
export async function addBenefit(actor: Actor, employeeId: number, year: number, input: Record<string, unknown>) {
  const runId = int(input, 'run_id', 'Lönekörning');
  const o = await overview(actor.companyId, year);
  const r = o.rows.find((x) => x.id === employeeId);
  if (!r) throw new NotFoundError('Den anställda');
  if (r.state !== 'over') throw new ValidationError('Bidraget är inom den skattefria gränsen');
  if (r.toAdd <= 0) throw new ConflictError('Förmånen är redan lagd på lönen');
  const added = await addExtraToRun(actor.companyId, { kind: 'wellness', ref: `${employeeId}:${year}`, employeeId, runId, cap: r.benefit, item: { type: 'benefit', description: `Friskvårdsbidrag ${year} över skattefri gräns (förmån)`, amount: r.toAdd } });
  await auditBy(sql, actor, 'wellness_benefit', 'payroll_run', runId, { employee_id: employeeId, amount: added });
  return added;
}
