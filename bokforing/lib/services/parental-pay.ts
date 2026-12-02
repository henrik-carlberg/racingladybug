import 'server-only';
import { sql } from '@/lib/db';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors';
import { auditBy } from '@/lib/server/audit';
import { parseAmount } from '@/lib/money';
import { today } from '@/lib/format';
import { DEFAULT_RULES, schedule, type Leave, type ParentalRules } from '@/lib/parental-pay';
import { addExtraToRun, draftRuns, paidByRef } from './pay-extras';
import { int, str } from './input';
import type { Actor } from './actor';

export async function rules(companyId: number): Promise<ParentalRules & { saved: boolean }> {
  const [r] = await sql<{ percent: number; max_months: number; min_employment_months: number; salary_cap: number | null }[]>`SELECT percent::float8 AS percent, max_months::float8 AS max_months,
    min_employment_months, salary_cap::float8 AS salary_cap FROM parental_pay_rules WHERE company_id = ${companyId}`;
  return r ? { percent: r.percent, maxMonths: r.max_months, minEmploymentMonths: r.min_employment_months, salaryCap: r.salary_cap, saved: true } : { ...DEFAULT_RULES, saved: false };
}

export async function overview(companyId: number) {
  const thisMonth = today().slice(0, 7);
  const [r, emps, leaves, paid, runs] = await Promise.all([
    rules(companyId),
    sql<{ id: number; name: string; salary: number; start: string | null }[]>`SELECT id, first_name || ' ' || last_name AS name, monthly_salary::float8 AS salary, to_char(employment_start,'YYYY-MM-DD') AS start
      FROM employees WHERE company_id = ${companyId} AND active ORDER BY last_name, first_name`,
    sql<{ employee_id: number; from: string; to: string; extent: number }[]>`SELECT employee_id, to_char(from_date,'YYYY-MM-DD') AS from, to_char(to_date,'YYYY-MM-DD') AS to, extent
      FROM absences WHERE company_id = ${companyId} AND kind = 'parental' AND status = 'approved' AND to_date >= CURRENT_DATE - interval '24 months'`,
    paidByRef(companyId, 'parental'),
    draftRuns(companyId),
  ]);
  const rows = emps.map((e) => {
    const ls: Leave[] = leaves.filter((l) => l.employee_id === e.id).map((l) => ({ from: l.from, to: l.to, extent: l.extent }));
    const s = schedule(ls, e.salary, e.start, r);
    const months = s.rows.map((m) => ({ ...m, paidIn: paid.get(`${e.id}:${m.month}`)?.period ?? null, due: m.month <= thisMonth }));
    const earned = months.filter((m) => m.due).reduce((a, m) => a + m.amount, 0);
    const paidSum = months.filter((m) => m.paidIn).reduce((a, m) => a + m.amount, 0);
    const usedMonths = s.rows.reduce((a, m) => a + m.used, 0);
    return { ...e, eligible: s.eligible, reason: s.reason, months, earned, paid: paidSum, remainingMonths: Math.max(0, Math.round((r.maxMonths - usedMonths) * 100) / 100) };
  }).filter((x) => x.months.length || x.reason);
  return { rules: r, rows, runs };
}

export async function saveRules(actor: Actor, input: Record<string, unknown>) {
  const num = (k: string, label: string, min: number, max: number) => {
    const v = Number(str(input, k).replace(',', '.'));
    if (!Number.isFinite(v) || v < min || v > max) throw new ValidationError(`${label} ska vara ${min}–${max}`);
    return v;
  };
  const percent = num('percent', 'Procentsatsen', 0.01, 100), maxMonths = num('max_months', 'Antal månader', 0.5, 36);
  const minEmp = int(input, 'min_employment_months', 'Anställningstid');
  if (minEmp < 0 || minEmp > 120) throw new ValidationError('Anställningstiden ska vara 0–120 månader');
  const capRaw = str(input, 'salary_cap');
  const cap = capRaw ? parseAmount(capRaw) : null;
  if (capRaw && (cap == null || cap <= 0)) throw new ValidationError('Ogiltigt lönetak');
  await sql`INSERT INTO parental_pay_rules (company_id, percent, max_months, min_employment_months, salary_cap) VALUES (${actor.companyId}, ${percent}, ${maxMonths}, ${minEmp}, ${cap})
    ON CONFLICT (company_id) DO UPDATE SET percent = EXCLUDED.percent, max_months = EXCLUDED.max_months, min_employment_months = EXCLUDED.min_employment_months, salary_cap = EXCLUDED.salary_cap`;
  await auditBy(sql, actor, 'save', 'parental_pay_rules', 0);
}

/** Lägger en månads föräldralön som lönerad på lönekörningen */
export async function addToRun(actor: Actor, employeeId: number, month: string, input: Record<string, unknown>) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new ValidationError('Ogiltig månad');
  const runId = int(input, 'run_id', 'Lönekörning');
  const o = await overview(actor.companyId);
  const e = o.rows.find((x) => x.id === employeeId);
  if (!e) throw new NotFoundError('Den anställda');
  if (!e.eligible) throw new ValidationError(e.reason ?? 'Ingen rätt till föräldralön');
  const m = e.months.find((x) => x.month === month);
  if (!m || m.amount <= 0) throw new ValidationError('Ingen föräldralön för månaden');
  if (!m.due) throw new ValidationError('Månaden har inte börjat');
  if (m.paidIn) throw new ConflictError(`Föräldralönen för ${month} är redan lagd på lönekörningen ${m.paidIn}`);
  await addExtraToRun(actor.companyId, { kind: 'parental', ref: `${employeeId}:${month}`, employeeId, runId, once: true, item: { type: 'salary', description: `Föräldralön ${month}`, amount: m.amount } });
  await auditBy(sql, actor, 'parental_pay', 'payroll_run', runId, { employee_id: employeeId, month, amount: m.amount });
}
