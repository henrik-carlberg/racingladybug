import 'server-only';
import { sql } from '@/lib/db';
import { accountSums } from '@/lib/server/ledger';
import { addDays, today } from '@/lib/format';
import { hhi, level, lossScenario, shares } from '@/lib/concentration';

export async function overview(companyId: number, lossId: number | null) {
  const t = today();
  const rev = await sql<{ id: number; name: string; revenue: number; receivable: number; credit_limit: number | null }[]>`
    SELECT c.id, c.name, COALESCE(SUM(i.total_net * COALESCE(i.exchange_rate, 1)) FILTER (WHERE i.invoice_date > ${t}::date - 365), 0)::float8 AS revenue,
      COALESCE(SUM(GREATEST(i.total - i.paid_amount - COALESCE(i.written_off_amount, 0), 0) * COALESCE(i.exchange_rate, 1)) FILTER (WHERE i.status = 'booked'), 0)::float8 AS receivable, c.credit_limit::float8 AS credit_limit
    FROM customers c JOIN invoices i ON i.customer_id = c.id AND i.company_id = c.company_id AND i.status <> 'draft'
    WHERE c.company_id = ${companyId} GROUP BY c.id, c.name, c.credit_limit`;
  const s = shares(rev.map((r) => ({ id: r.id, revenue: r.revenue })));
  const byId = new Map(rev.map((r) => [r.id, r]));
  let contracts = new Map<number, { name: string; end: string | null; notice: number }[]>();
  if ((await sql<{ ok: boolean }[]>`SELECT to_regclass('avt_contracts') IS NOT NULL AS ok`)[0].ok) {
    const cs = await sql<{ customer_id: number; name: string; end: string | null; notice: number }[]>`SELECT customer_id, name, to_char(end_date,'YYYY-MM-DD') AS end, notice_months AS notice FROM avt_contracts WHERE company_id = ${companyId} AND status = 'active'`;
    contracts = cs.reduce((m, c) => m.set(c.customer_id, [...(m.get(c.customer_id) ?? []), c]), new Map<number, { name: string; end: string | null; notice: number }[]>());
  }
  const soon = addDays(t, 365);
  const rows = s.rows.map((r) => {
    const c = byId.get(r.id)!, k = contracts.get(r.id) ?? [];
    return { ...r, name: c.name, receivable: c.receivable, creditLimit: c.credit_limit, overLimit: c.credit_limit != null && c.receivable > c.credit_limit,
      contracts: k, expiring: k.filter((x) => x.end && x.end <= soon) };
  });
  const index = hhi(rows.map((r) => r.share));
  const top = rows[0]?.share ?? 0;
  const sums = await accountSums(companyId, addDays(t, -364), t);
  const range = (a: number, b: number) => [...sums].filter(([n]) => n >= a && n <= b).reduce((x, [, v]) => x + Number(v), 0);
  const revenue = -range(3000, 3999), goods = range(4000, 4999), result = -range(3000, 8999);
  const marginPct = revenue > 0 ? Math.round((revenue - goods) / revenue * 1000) / 10 : 0;
  const target = rows.find((r) => r.id === lossId) ?? rows[0] ?? null;
  const scenario = target ? { customer: target, ...lossScenario({ revenue: target.revenue, marginPct, vatPct: 25, result, receivable: target.receivable }) } : null;
  return { total: s.total, rows, hhi: index, top, top3: Math.round(rows.slice(0, 3).reduce((a, r) => a + r.share, 0) * 10) / 10, top5: Math.round(rows.slice(0, 5).reduce((a, r) => a + r.share, 0) * 10) / 10,
    level: level(index, top), marginPct, result, scenario, exposure: rows.reduce((a, r) => a + r.receivable, 0) };
}
