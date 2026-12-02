import 'server-only';
import { sql } from '@/lib/db';
import { addDays, today } from '@/lib/format';
import { OT_4W_H, OT_YEAR_H, dailyRest, overtime, toMin, weeklyRest, type Interval } from '@/lib/working-time';

/** Arbetspass ur schemat och tidrapporter med klockslag (arbetstid), i lokal tid */
export async function overview(companyId: number) {
  const t = today(), year = Number(t.slice(0, 4));
  const from = addDays(`${year}-01-01`, -28), to = addDays(t, 28);
  const emps = await sql<{ id: number; name: string; user_id: number | null; hours: number }[]>`SELECT id, first_name || ' ' || last_name AS name, user_id, COALESCE(hours_per_week, 40)::float8 AS hours
    FROM employees WHERE company_id = ${companyId} AND active ORDER BY last_name, first_name`;
  const shifts = await sql<{ employee_id: number; s: string; e: string }[]>`SELECT employee_id, to_char(starts_at AT TIME ZONE 'Europe/Stockholm','YYYY-MM-DD"T"HH24:MI') AS s,
    to_char(ends_at AT TIME ZONE 'Europe/Stockholm','YYYY-MM-DD"T"HH24:MI') AS e FROM shifts WHERE company_id = ${companyId} AND employee_id IS NOT NULL AND starts_at >= ${from}::date AND starts_at < ${to}::date + 1`;
  const entries = await sql<{ user_id: number; d: string; s: string; e: string }[]>`SELECT user_id, to_char(date,'YYYY-MM-DD') AS d, to_char(start_time,'HH24:MI') AS s, to_char(end_time,'HH24:MI') AS e
    FROM time_entries WHERE company_id = ${companyId} AND kind = 'work' AND start_time IS NOT NULL AND end_time IS NOT NULL AND date BETWEEN ${from} AND ${to}`;
  const recent = addDays(t, -28);
  const rows = emps.map((e) => {
    const list: Interval[] = [
      ...shifts.filter((s) => s.employee_id === e.id).map((s) => ({ start: toMin(s.s), end: toMin(s.e) })),
      ...entries.filter((x) => e.user_id && x.user_id === e.user_id).map((x) => { const start = toMin(`${x.d}T${x.s}`); let end = toMin(`${x.d}T${x.e}`); if (end <= start) end += 24 * 60; return { start, end }; }),
    ];
    const rest = dailyRest(list), week = weeklyRest(list), ot = overtime(list, e.hours, year);
    const flagged = rest.some((r) => r.date >= recent) || week.some((w) => w.week >= addDays(recent, -6)) || ot.over4w || ot.overYear || ot.nearYear;
    return { id: e.id, name: e.name, hoursPerWeek: e.hours, passes: list.length, rest, week, ot, flagged };
  });
  return { year, rows, flagged: rows.filter((r) => r.flagged).length, limits: { ot4w: OT_4W_H, otYear: OT_YEAR_H } };
}
