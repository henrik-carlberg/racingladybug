import 'server-only';
import { sql } from '@/lib/db';
import { today } from '@/lib/format';
import { cohorts, lifetimeValue, lostValuable, quarterOf, type Sale } from '@/lib/cohorts';

export async function overview(companyId: number) {
  const t = today();
  const sales = await sql<Sale[]>`SELECT customer_id AS customer, to_char(invoice_date,'YYYY-MM-DD') AS date, total_net::float8 AS net
    FROM invoices WHERE company_id = ${companyId} AND status <> 'draft' AND invoice_date <= ${t} ORDER BY invoice_date`;
  // Bruttomarginal senaste 12 månaderna ur bokföringen (försäljning 30–37 minus varor och material 40–49)
  const [m] = await sql<{ sales: number; goods: number }[]>`SELECT COALESCE(SUM(CASE WHEN l.account_number BETWEEN 3000 AND 3799 THEN l.credit - l.debit END), 0)::float8 AS sales,
    COALESCE(SUM(CASE WHEN l.account_number BETWEEN 4000 AND 4999 THEN l.debit - l.credit END), 0)::float8 AS goods
    FROM voucher_lines l JOIN vouchers v ON v.id = l.voucher_id WHERE v.company_id = ${companyId} AND v.date > ${t}::date - 365 AND v.date <= ${t}`;
  const grossMargin = m.sales > 0 ? Math.max(0, (m.sales - m.goods) / m.sales) : 1;
  const names = new Map((await sql<{ id: number; name: string }[]>`SELECT id, name FROM customers WHERE company_id = ${companyId}`).map((c) => [c.id, c.name]));
  const cs = cohorts(sales, t);
  const firstQ = new Map<number, string>();
  for (const s of sales) if (!firstQ.has(s.customer)) firstQ.set(s.customer, quarterOf(s.date)); // sales är sorterade på datum
  const perCohort = cs.map((c) => ({ ...c, clv: lifetimeValue(sales.filter((s) => firstQ.get(s.customer) === c.quarter), grossMargin).clv }));
  return { cohorts: perCohort, total: lifetimeValue(sales, grossMargin), grossMargin: Math.round(grossMargin * 1000) / 10,
    lost: lostValuable(sales, t).map((l) => ({ ...l, name: names.get(l.customer) ?? '?' })) };
}
