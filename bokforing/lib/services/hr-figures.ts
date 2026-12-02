import 'server-only';
import { sql } from '@/lib/db';
import { today } from '@/lib/format';
import { hrFigures } from '@/lib/hr-figures';

export async function overview(companyId: number) {
  const t = today(), y = Number(t.slice(0, 4));
  const emps = await sql<{ start: string | null; end: string | null; hoursPerWeek: number }[]>`SELECT to_char(employment_start,'YYYY-MM-DD') AS start, to_char(employment_end,'YYYY-MM-DD') AS "end",
    COALESCE(hours_per_week, 40)::float8 AS "hoursPerWeek" FROM employees WHERE company_id = ${companyId} AND (employment_start IS NOT NULL OR active)`;
  const sick = await sql<{ from: string; to: string }[]>`SELECT to_char(from_date,'YYYY-MM-DD') AS "from", to_char(to_date,'YYYY-MM-DD') AS "to" FROM absences
    WHERE company_id = ${companyId} AND kind = 'sick' AND status = 'approved' AND to_date >= ${`${y - 2}-01-01`}`;
  const money = await sql<{ year: number; personnel: number; revenue: number }[]>`SELECT EXTRACT(YEAR FROM v.date)::int AS year,
      COALESCE(SUM(CASE WHEN l.account_number BETWEEN 7000 AND 7699 THEN l.debit - l.credit END), 0)::float8 AS personnel,
      COALESCE(SUM(CASE WHEN l.account_number BETWEEN 3000 AND 3799 THEN l.credit - l.debit END), 0)::float8 AS revenue
    FROM voucher_lines l JOIN vouchers v ON v.id = l.voucher_id WHERE v.company_id = ${companyId} AND v.date >= ${`${y - 2}-01-01`} AND v.date <= ${t} GROUP BY 1`;
  const years = [y, y - 1, y - 2].map((yr) => { const m = money.find((x) => x.year === yr); return hrFigures(emps, sick, yr, t, Math.round(m?.personnel ?? 0), Math.round(m?.revenue ?? 0)); });
  return { years: years.filter((f) => f.average > 0 || f.leavers > 0) };
}
