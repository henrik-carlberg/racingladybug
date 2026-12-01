import 'server-only';
import { sql } from '@/lib/db';
import { today } from '@/lib/format';
import { metrics, release, type Point } from '@/lib/working-capital';

/** Månadsslut de senaste 12 månaderna och samma månader året innan */
export async function series(companyId: number) {
  const t = today();
  const rows = await sql<{ month: string; receivables: number; inventory: number; payables: number; revenue12: number; cogs12: number; purchases12: number }[]>`
    WITH m AS (SELECT (date_trunc('month', ${t}::date) - (n || ' months')::interval - interval '1 day')::date AS me FROM generate_series(0, 24) n)
    SELECT to_char(m.me, 'YYYY-MM') AS month,
      COALESCE(SUM(l.debit - l.credit) FILTER (WHERE l.account_number BETWEEN 1500 AND 1599 AND v.date <= m.me), 0)::float8 AS receivables,
      COALESCE(SUM(l.debit - l.credit) FILTER (WHERE l.account_number BETWEEN 1400 AND 1499 AND v.date <= m.me), 0)::float8 AS inventory,
      COALESCE(-SUM(l.debit - l.credit) FILTER (WHERE l.account_number BETWEEN 2440 AND 2449 AND v.date <= m.me), 0)::float8 AS payables,
      COALESCE(-SUM(l.debit - l.credit) FILTER (WHERE l.account_number BETWEEN 3000 AND 3799 AND v.date > m.me - interval '1 year' AND v.date <= m.me), 0)::float8 AS revenue12,
      COALESCE(SUM(l.debit - l.credit) FILTER (WHERE l.account_number BETWEEN 4000 AND 4999 AND v.date > m.me - interval '1 year' AND v.date <= m.me), 0)::float8 AS cogs12,
      COALESCE(SUM(l.debit - l.credit) FILTER (WHERE l.account_number BETWEEN 4000 AND 6999 AND v.date > m.me - interval '1 year' AND v.date <= m.me), 0)::float8 AS purchases12
    FROM m LEFT JOIN vouchers v ON v.company_id = ${companyId} AND v.date <= m.me LEFT JOIN voucher_lines l ON l.voucher_id = v.id
    GROUP BY m.me ORDER BY m.me`;
  return rows.map((r) => metrics(r as Point));
}

export async function overview(companyId: number, days: { dso: number; dio: number; dpo: number }) {
  const all = await series(companyId);
  const last12 = all.slice(-12), now = all[all.length - 1], yearAgo = all[all.length - 13] ?? null;
  return { months: last12.map((m) => ({ ...m, prior: all.find((x) => x.month === `${Number(m.month.slice(0, 4)) - 1}${m.month.slice(4)}`) ?? null })), now, yearAgo, release: release(now, days) };
}
