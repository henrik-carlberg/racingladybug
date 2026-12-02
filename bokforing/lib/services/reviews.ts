import 'server-only';
import { sql } from '@/lib/db';
import { NotFoundError, ValidationError } from '@/lib/errors';
import { auditBy } from '@/lib/server/audit';
import { today } from '@/lib/format';
import { goalsDueSoon, reviewStatus } from '@/lib/reviews';
import type { Actor } from './actor';
import { str } from './input';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const date = (v: unknown, label: string, required = false) => {
  const s = String(v ?? '').trim();
  if (!s) { if (required) throw new ValidationError(`Ange ${label}`); return null; }
  if (!DATE.test(s) || Number.isNaN(Date.parse(s))) throw new ValidationError(`Ogiltigt datum för ${label}`);
  return s;
};

export async function overview(companyId: number) {
  const t = today();
  const employees = await sql<{ id: number; name: string; start: string | null }[]>`SELECT id, first_name || ' ' || last_name AS name, to_char(employment_start,'YYYY-MM-DD') AS start
    FROM employees WHERE company_id = ${companyId} AND active AND (employment_end IS NULL OR employment_end >= ${t}) ORDER BY last_name, first_name`;
  const reviews = await sql<{ id: number; employee_id: number; planned_on: string; held_on: string | null; notes: string }[]>`SELECT id, employee_id, to_char(planned_on,'YYYY-MM-DD') AS planned_on,
    to_char(held_on,'YYYY-MM-DD') AS held_on, notes FROM employee_reviews WHERE company_id = ${companyId} ORDER BY COALESCE(held_on, planned_on) DESC, id DESC`;
  const goals = await sql<{ id: number; review_id: number; title: string; due_date: string | null; status: string; followed_up_on: string | null; note: string }[]>`SELECT g.id, g.review_id, g.title,
    to_char(g.due_date,'YYYY-MM-DD') AS due_date, g.status, to_char(g.followed_up_on,'YYYY-MM-DD') AS followed_up_on, g.note
    FROM review_goals g JOIN employee_reviews r ON r.id = g.review_id WHERE r.company_id = ${companyId} ORDER BY g.due_date NULLS LAST, g.id`;
  const rows = employees.map((e) => {
    const mine = reviews.filter((r) => r.employee_id === e.id);
    const lastHeld = mine.filter((r) => r.held_on).map((r) => r.held_on!).sort().pop() ?? null;
    const planned = mine.filter((r) => !r.held_on).map((r) => r.planned_on).sort()[0] ?? null;
    return { ...e, lastHeld, planned, plannedId: mine.find((r) => !r.held_on && r.planned_on === planned)?.id ?? null, status: reviewStatus({ lastHeld, planned, start: e.start, today: t }) };
  });
  const ename = (id: number) => employees.find((e) => e.id === id)?.name ?? '?';
  const withGoals = reviews.filter((r) => r.held_on).map((r) => ({ ...r, employee: ename(r.employee_id), goals: goals.filter((g) => g.review_id === r.id) }));
  const due = goalsDueSoon(goals, t).map((g) => ({ ...g, employee: ename(reviews.find((r) => r.id === g.review_id)?.employee_id ?? 0) }));
  const year = t.slice(0, 4);
  const heldThisYear = new Set(reviews.filter((r) => r.held_on?.startsWith(year)).map((r) => r.employee_id)).size;
  return { employees: rows, reviews: withGoals, due, year, heldThisYear, overdue: rows.filter((r) => r.status === 'overdue').length };
}

/** Förfallna samtal och mål som snart ska följas upp (för att göra-listan) */
export async function todoCounts(companyId: number) {
  const o = await overview(companyId);
  return { overdue: o.overdue, goals: o.due.length };
}

const ownEmployee = async (companyId: number, id: number) => { const [e] = await sql`SELECT 1 FROM employees WHERE id = ${id} AND company_id = ${companyId}`; if (!e) throw new NotFoundError('Den anställda'); };

export async function plan(actor: Actor, input: Record<string, unknown>) {
  const employeeId = Number(input.employee_id);
  await ownEmployee(actor.companyId, employeeId);
  const plannedOn = date(input.planned_on, 'datum för samtalet', true)!;
  const [r] = await sql<{ id: number }[]>`INSERT INTO employee_reviews ${sql({ company_id: actor.companyId, employee_id: employeeId, planned_on: plannedOn, created_by: actor.userId })} RETURNING id`;
  await auditBy(sql, actor, 'plan', 'employee_review', r.id);
}

/** Samtalet är hållet: anteckningar och upp till tre mål */
export async function hold(actor: Actor, id: number, input: Record<string, unknown>) {
  const heldOn = date(input.held_on, 'datum', true)!;
  if (heldOn > today()) throw new ValidationError('Ett samtal kan inte registreras som hållet i framtiden');
  await sql.begin(async (tx) => {
    const r = await tx`UPDATE employee_reviews SET held_on = ${heldOn}, notes = ${str(input, 'notes', { max: 5000 })} WHERE id = ${id} AND company_id = ${actor.companyId} AND held_on IS NULL RETURNING id`;
    if (!r.length) throw new NotFoundError('Samtalet');
    for (const i of [1, 2, 3]) {
      const title = str(input, `goal_${i}`, { max: 300 });
      if (title) await tx`INSERT INTO review_goals ${tx({ review_id: id, title, due_date: date(input[`due_${i}`], 'slutdatum för målet') })}`;
    }
  });
  await auditBy(sql, actor, 'hold', 'employee_review', id);
}

export async function followUp(actor: Actor, goalId: number, input: Record<string, unknown>) {
  const status = String(input.status ?? '');
  if (!['met', 'not_met', 'open'].includes(status)) throw new ValidationError('Välj om målet är uppfyllt');
  const r = await sql`UPDATE review_goals g SET status = ${status}, followed_up_on = ${status === 'open' ? null : today()}, note = ${str(input, 'note', { max: 1000 })}
    FROM employee_reviews r WHERE g.id = ${goalId} AND r.id = g.review_id AND r.company_id = ${actor.companyId} RETURNING g.id`;
  if (!r.length) throw new NotFoundError('Målet');
  await auditBy(sql, actor, 'follow_up', 'review_goal', goalId);
}
