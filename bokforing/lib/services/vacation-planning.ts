import 'server-only';
import { sql } from '@/lib/db';
import { ValidationError } from '@/lib/errors';
import { today } from '@/lib/format';
import { FOUR_WEEKS, awayPerWeek, longestSummerRun, summerWeeks, type Leave } from '@/lib/vacation-planning';
import { decide } from './absence';
import type { Actor } from './actor';

export async function planningYear() { const t = today(); return Number(t.slice(0, 4)) + (Number(t.slice(5, 7)) > 8 ? 1 : 0); }

export async function overview(companyId: number, yearArg?: number) {
  const year = yearArg ?? await planningYear();
  const [s] = await sql<{ max_away: number }[]>`SELECT max_away FROM vacation_planning WHERE company_id = ${companyId}`;
  const maxAway = s?.max_away ?? 1;
  const emps = await sql<{ id: number; name: string }[]>`SELECT id, first_name || ' ' || last_name AS name FROM employees WHERE company_id = ${companyId} AND active ORDER BY last_name, first_name`;
  const leaves = await sql<(Leave & { id: number })[]>`SELECT id, employee_id AS employee, to_char(from_date,'YYYY-MM-DD') AS "from", to_char(to_date,'YYYY-MM-DD') AS "to", status
    FROM absences WHERE company_id = ${companyId} AND kind = 'vacation' AND status IN ('approved', 'requested') AND from_date <= ${`${year}-08-31`} AND to_date >= ${`${year}-05-25`}`;
  const weeks = summerWeeks(year);
  const approved = leaves.filter((l) => l.status === 'approved');
  const away = awayPerWeek(leaves, weeks), awayApproved = awayPerWeek(approved, weeks);
  const rows = emps.map((e) => {
    const mine = leaves.filter((l) => l.employee === e.id);
    const perWeek = weeks.map((w) => { const a = away.find((x) => x.week === w)!.employees.includes(e.id); if (!a) return 'none'; return awayPerWeek(mine.filter((l) => l.status === 'approved'), [w])[0].employees.length ? 'approved' : 'requested'; });
    const run = longestSummerRun(mine, year);
    return { ...e, perWeek, run, fourWeeks: run >= FOUR_WEEKS };
  });
  const conflicts = away.filter((w) => w.employees.length > maxAway).map((w) => w.week);
  const pending = leaves.filter((l) => l.status === 'requested').map((l) => {
    const clash = awayPerWeek([...approved, l], weeks).filter((w) => w.employees.length > maxAway && w.employees.includes(l.employee)).map((w) => w.week);
    return { ...l, employeeName: emps.find((e) => e.id === l.employee)?.name ?? '?', clash };
  });
  return { year, maxAway, weeks, rows, conflicts, away: away.map((w) => ({ week: w.week, count: w.employees.length, approved: awayApproved.find((x) => x.week === w.week)!.employees.length })), pending, missingFour: rows.filter((r) => !r.fourWeeks).length };
}

export async function setMaxAway(actor: Actor, input: Record<string, unknown>) {
  const n = Number(input.max_away);
  if (!Number.isInteger(n) || n < 1 || n > 1000) throw new ValidationError('Ange hur många som högst får vara lediga samma vecka');
  await sql`INSERT INTO vacation_planning (company_id, max_away) VALUES (${actor.companyId}, ${n}) ON CONFLICT (company_id) DO UPDATE SET max_away = EXCLUDED.max_away`;
}

export const approve = (actor: Actor, id: number, ok: boolean) => decide(actor, id, ok);
