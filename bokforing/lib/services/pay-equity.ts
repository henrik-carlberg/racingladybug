import 'server-only';
import { sql } from '@/lib/db';
import { NotFoundError, ValidationError } from '@/lib/errors';
import { auditBy } from '@/lib/server/audit';
import { DOCUMENTATION_FROM, findings, groupStats, sexFromPnr, type GroupIn } from '@/lib/pay-equity';
import { int, optInt, str } from './input';
import type { Actor } from './actor';

const activeEmps = (companyId: number) => sql<{ id: number; name: string; title: string; personal_number: string; monthly_salary: number; hours: number; group_id: number | null }[]>`
  SELECT e.id, e.first_name || ' ' || e.last_name AS name, e.title, e.personal_number, e.monthly_salary::float8 AS monthly_salary, e.hours_per_week::float8 AS hours, m.group_id
  FROM employees e LEFT JOIN pay_equity_members m ON m.employee_id = e.id
  WHERE e.company_id = ${companyId} AND e.active AND (e.employment_end IS NULL OR e.employment_end >= CURRENT_DATE) ORDER BY e.last_name, e.first_name`;

export async function overview(companyId: number, year: number) {
  const [emps, groups, [survey]] = await Promise.all([
    activeEmps(companyId),
    sql<{ id: number; name: string; level: number }[]>`SELECT id, name, level FROM pay_equity_groups WHERE company_id = ${companyId} ORDER BY level DESC, name`,
    sql<{ threshold: number; analysis: string; action_plan: string; done_at: string | null }[]>`SELECT threshold::float8 AS threshold, analysis, action_plan, to_char(done_at,'YYYY-MM-DD') AS done_at FROM pay_equity_surveys WHERE company_id = ${companyId} AND year = ${year}`,
  ]);
  const threshold = survey?.threshold ?? 5;
  const gs: (GroupIn & { members: string[] })[] = groups.map((g) => {
    const mem = emps.filter((e) => e.group_id === g.id);
    return { ...g, members: mem.map((e) => e.name), stat: groupStats(mem.map((e) => ({ sex: sexFromPnr(e.personal_number), salary: e.monthly_salary, hours: e.hours }))) };
  });
  return {
    year, threshold, survey: survey ?? null, groups: gs, findings: findings(gs, threshold),
    employees: emps.map((e) => ({ id: e.id, name: e.name, title: e.title, sex: sexFromPnr(e.personal_number), group_id: e.group_id })),
    unassigned: emps.filter((e) => !e.group_id).length,
    documentationRequired: emps.length >= DOCUMENTATION_FROM,
  };
}

/** Att göra: minst tio anställda och årets kartläggning är inte klar */
export async function todoCount(companyId: number) {
  const [r] = await sql<{ n: number; done: boolean }[]>`SELECT (SELECT count(*)::int FROM employees WHERE company_id = ${companyId} AND active AND (employment_end IS NULL OR employment_end >= CURRENT_DATE)) AS n,
    EXISTS (SELECT 1 FROM pay_equity_surveys WHERE company_id = ${companyId} AND year = extract(year FROM CURRENT_DATE)::int AND done_at IS NOT NULL) AS done`;
  return r.n >= DOCUMENTATION_FROM && !r.done ? 1 : 0;
}

export async function addGroup(actor: Actor, input: Record<string, unknown>) {
  const name = str(input, 'name', { required: true, label: 'Namn', max: 150 });
  const level = int(input, 'level', 'Nivå');
  if (level < 1 || level > 10) throw new ValidationError('Nivån ska vara 1–10');
  const [g] = await sql<{ id: number }[]>`INSERT INTO pay_equity_groups (company_id, name, level) VALUES (${actor.companyId}, ${name}, ${level})
    ON CONFLICT (company_id, name) DO UPDATE SET level = EXCLUDED.level RETURNING id`;
  await auditBy(sql, actor, 'save', 'pay_equity_group', g.id);
}

/** Placerar anställda i grupper (fält group_<anställd-id>) */
export async function assign(actor: Actor, input: Record<string, unknown>) {
  const emps = await activeEmps(actor.companyId);
  const groups = new Set((await sql<{ id: number }[]>`SELECT id FROM pay_equity_groups WHERE company_id = ${actor.companyId}`).map((g) => g.id));
  await sql.begin(async (tx) => {
    for (const e of emps) {
      const k = `group_${e.id}`; if (!(k in input)) continue;
      const g = optInt(input, k, 'Grupp');
      if (g == null) { await tx`DELETE FROM pay_equity_members WHERE employee_id = ${e.id}`; continue; }
      if (!groups.has(g)) throw new NotFoundError('Gruppen');
      await tx`INSERT INTO pay_equity_members (employee_id, group_id) VALUES (${e.id}, ${g}) ON CONFLICT (employee_id) DO UPDATE SET group_id = EXCLUDED.group_id`;
    }
  });
  await auditBy(sql, actor, 'assign', 'pay_equity_group', 0);
}

export async function saveSurvey(actor: Actor, year: number, input: Record<string, unknown>) {
  const raw = str(input, 'threshold').replace(',', '.');
  const threshold = raw ? Number(raw) : 5;
  if (!Number.isFinite(threshold) || threshold < 0 || threshold > 50) throw new ValidationError('Gränsen ska vara 0–50 %');
  const analysis = str(input, 'analysis', { max: 10000 }), plan = str(input, 'action_plan', { max: 10000 });
  const done = input.done === 'on' || input.done === '1';
  if (done && !analysis) throw new ValidationError('Skriv analysen innan kartläggningen markeras som klar');
  await sql`INSERT INTO pay_equity_surveys (company_id, year, threshold, analysis, action_plan, done_at) VALUES (${actor.companyId}, ${year}, ${threshold}, ${analysis}, ${plan}, ${done ? sql`now()` : null})
    ON CONFLICT (company_id, year) DO UPDATE SET threshold = EXCLUDED.threshold, analysis = EXCLUDED.analysis, action_plan = EXCLUDED.action_plan,
      done_at = CASE WHEN ${done} THEN COALESCE(pay_equity_surveys.done_at, now()) ELSE NULL END`;
  await auditBy(sql, actor, 'save', 'pay_equity_survey', year);
}
