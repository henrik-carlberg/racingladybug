import 'server-only';
import { sql } from '@/lib/db';
import { addDays, today } from '@/lib/format';
import { APP_NAME } from '@/lib/brand';
import { mailConfigured, sendMail } from '@/lib/server/mail';
import { expectedMinutes, lastWeek, missing } from '@/lib/time-reminders';
import { sendToUsers } from './push';

/** Anställda som rapporterar tid (minst en tidrapport de senaste åtta veckorna) och saknar tid för förra veckan */
export async function overview(companyId: number) {
  const week = lastWeek(today()), weekEnd = addDays(week, 6);
  const emps = await sql<{ id: number; name: string; user_id: number; email: string; hours: number }[]>`SELECT e.id, e.first_name || ' ' || e.last_name AS name, e.user_id,
      COALESCE(NULLIF(e.email, ''), u.email) AS email, COALESCE(e.hours_per_week, 40)::float8 AS hours
    FROM employees e JOIN users u ON u.id = e.user_id WHERE e.company_id = ${companyId} AND e.active AND (e.employment_end IS NULL OR e.employment_end >= ${week})
      AND EXISTS (SELECT 1 FROM memberships m WHERE m.user_id = e.user_id AND m.company_id = e.company_id)
      AND EXISTS (SELECT 1 FROM time_entries t WHERE t.company_id = e.company_id AND t.user_id = e.user_id AND t.date >= ${week}::date - 56)
    ORDER BY e.last_name, e.first_name`;
  if (!emps.length) return { week, rows: [], missing: 0 };
  const reported = await sql<{ user_id: number; minutes: number }[]>`SELECT user_id, SUM(minutes)::int AS minutes FROM time_entries WHERE company_id = ${companyId} AND date BETWEEN ${week} AND ${weekEnd} GROUP BY user_id`;
  const scheduled = await sql<{ employee_id: number; minutes: number }[]>`SELECT employee_id, SUM(EXTRACT(EPOCH FROM ends_at - starts_at) / 60)::int AS minutes FROM shifts
    WHERE company_id = ${companyId} AND starts_at >= ${week}::date AND starts_at < ${weekEnd}::date + 1 GROUP BY employee_id`;
  const absence = await sql<{ employee_id: number; from: string; to: string }[]>`SELECT employee_id, to_char(from_date,'YYYY-MM-DD') AS "from", to_char(to_date,'YYYY-MM-DD') AS "to" FROM absences
    WHERE company_id = ${companyId} AND status = 'approved' AND from_date <= ${weekEnd} AND to_date >= ${week}`;
  const sent = new Set((await sql<{ employee_id: number }[]>`SELECT employee_id FROM time_reminders WHERE company_id = ${companyId} AND week = ${week}`).map((r) => r.employee_id));
  const rows = emps.map((e) => {
    const expected = expectedMinutes({ scheduledMinutes: scheduled.find((s) => s.employee_id === e.id)?.minutes ?? 0, hoursPerWeek: e.hours, week, absence: absence.filter((a) => a.employee_id === e.id) });
    const rep = reported.find((r) => r.user_id === e.user_id)?.minutes ?? 0;
    return { id: e.id, name: e.name, userId: e.user_id, email: e.email, expected, reported: rep, missing: missing(expected, rep), reminded: sent.has(e.id) };
  });
  return { week, rows, missing: rows.filter((r) => r.missing > 0).length };
}

const h = (m: number) => (Math.round((m / 60) * 10) / 10).toLocaleString('sv-SE');

/** Skickar påminnelser (pushnotis och e-post) till de som saknar tid och inte redan påmints för veckan */
export async function remind(companyId: number) {
  const o = await overview(companyId);
  const [c] = await sql<{ name: string }[]>`SELECT name FROM companies WHERE id = ${companyId}`;
  let n = 0;
  for (const r of o.rows.filter((x) => x.missing > 0 && !x.reminded)) {
    const body = `Tidrapporten för veckan ${o.week} är inte komplett: ${h(r.reported)} av ${h(r.expected)} timmar rapporterade.`;
    await sendToUsers([r.userId], 'time', { title: `${c.name}: tidrapport saknas`, body, url: `/c/${companyId}/tid`, tag: `time-${companyId}-${o.week}` }).catch(() => 0);
    if (mailConfigured() && r.email) await sendMail(r.email, `${APP_NAME}: tidrapport saknas för ${c.name}`, `${body}\n\nRapportera tiden i ${APP_NAME}.`).catch(() => false);
    await sql`INSERT INTO time_reminders (company_id, employee_id, week) VALUES (${companyId}, ${r.id}, ${o.week}) ON CONFLICT DO NOTHING`;
    n++;
  }
  return n;
}

/** Daglig körning – skickar på måndagar */
export async function remindAll() {
  if (new Date(today() + 'T12:00:00Z').getUTCDay() !== 1) return 0;
  const cs = await sql<{ company_id: number }[]>`SELECT DISTINCT company_id FROM time_entries WHERE date >= current_date - 56`;
  let n = 0;
  for (const c of cs) { try { n += await remind(c.company_id); } catch { /* nästa bolag */ } }
  return n;
}
