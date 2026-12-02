import 'server-only';
import { sql } from '@/lib/db';
import { NotFoundError, ValidationError } from '@/lib/errors';
import { auditBy } from '@/lib/server/audit';
import { today } from '@/lib/format';
import { signals } from '@/lib/sickness';
import type { Actor } from './actor';
import { str } from './input';

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export async function overview(companyId: number) {
  const t = today();
  const emps = await sql<{ id: number; name: string }[]>`SELECT id, first_name || ' ' || last_name AS name FROM employees WHERE company_id = ${companyId} AND active ORDER BY last_name, first_name`;
  const sick = await sql<{ employee_id: number; from: string; to: string }[]>`SELECT employee_id, to_char(from_date,'YYYY-MM-DD') AS "from", to_char(to_date,'YYYY-MM-DD') AS "to"
    FROM absences WHERE company_id = ${companyId} AND kind = 'sick' AND status = 'approved' AND to_date >= ${t}::date - 400`;
  const plans = await sql<{ id: number; employee_id: number; reason: string; started_on: string; status: string }[]>`SELECT id, employee_id, reason, to_char(started_on,'YYYY-MM-DD') AS started_on, status
    FROM rehab_plans WHERE company_id = ${companyId} ORDER BY started_on DESC, id DESC`;
  const actions = await sql<{ id: number; plan_id: number; title: string; owner: string; due_date: string | null; done_on: string | null }[]>`SELECT a.id, a.plan_id, a.title, a.owner,
    to_char(a.due_date,'YYYY-MM-DD') AS due_date, to_char(a.done_on,'YYYY-MM-DD') AS done_on FROM rehab_actions a JOIN rehab_plans p ON p.id = a.plan_id WHERE p.company_id = ${companyId} ORDER BY a.due_date NULLS LAST, a.id`;
  const rows = emps.map((e) => {
    const s = signals(sick.filter((x) => x.employee_id === e.id), t);
    const open = plans.find((p) => p.employee_id === e.id && p.status === 'open') ?? null;
    return { ...e, ...s, plan: open, needsPlan: (s.repeated || s.long) && !open };
  });
  const due = actions.filter((a) => !a.done_on && a.due_date && a.due_date <= t && plans.find((p) => p.id === a.plan_id)?.status === 'open');
  const ename = (id: number) => emps.find((e) => e.id === id)?.name ?? '?';
  return { rows, plans: plans.map((p) => ({ ...p, employee: ename(p.employee_id), actions: actions.filter((a) => a.plan_id === p.id) })), due, needsPlan: rows.filter((r) => r.needsPlan).length };
}

export async function todoCounts(companyId: number) { const o = await overview(companyId); return { needsPlan: o.needsPlan, due: o.due.length }; }

export async function startPlan(actor: Actor, input: Record<string, unknown>) {
  const employeeId = Number(input.employee_id);
  const [e] = await sql`SELECT 1 FROM employees WHERE id = ${employeeId} AND company_id = ${actor.companyId}`;
  if (!e) throw new NotFoundError('Den anställda');
  const [open] = await sql`SELECT 1 FROM rehab_plans WHERE company_id = ${actor.companyId} AND employee_id = ${employeeId} AND status = 'open'`;
  if (open) throw new ValidationError('Det finns redan en öppen plan för den anställda');
  const [p] = await sql<{ id: number }[]>`INSERT INTO rehab_plans ${sql({ company_id: actor.companyId, employee_id: employeeId, reason: str(input, 'reason', { max: 1000 }), started_on: today(), created_by: actor.userId })} RETURNING id`;
  await auditBy(sql, actor, 'start', 'rehab_plan', p.id);
}

export async function addAction(actor: Actor, planId: number, input: Record<string, unknown>) {
  const [p] = await sql`SELECT 1 FROM rehab_plans WHERE id = ${planId} AND company_id = ${actor.companyId} AND status = 'open'`;
  if (!p) throw new NotFoundError('Planen');
  const due = String(input.due_date ?? '').trim();
  if (due && !DATE.test(due)) throw new ValidationError('Ogiltigt datum');
  await sql`INSERT INTO rehab_actions ${sql({ plan_id: planId, title: str(input, 'title', { required: true, label: 'Åtgärd', max: 300 }), owner: str(input, 'owner', { max: 150 }), due_date: due || null })}`;
  await auditBy(sql, actor, 'add_action', 'rehab_plan', planId);
}

export async function doneAction(actor: Actor, actionId: number) {
  const r = await sql`UPDATE rehab_actions a SET done_on = ${today()} FROM rehab_plans p WHERE a.id = ${actionId} AND p.id = a.plan_id AND p.company_id = ${actor.companyId} AND p.status = 'open' RETURNING a.id`;
  if (!r.length) throw new NotFoundError('Åtgärden');
}

export async function closePlan(actor: Actor, planId: number) {
  const r = await sql`UPDATE rehab_plans SET status = 'closed', closed_on = ${today()} WHERE id = ${planId} AND company_id = ${actor.companyId} AND status = 'open' RETURNING id`;
  if (!r.length) throw new NotFoundError('Planen');
  await auditBy(sql, actor, 'close', 'rehab_plan', planId);
}
