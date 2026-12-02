import 'server-only';
import { sql } from '@/lib/db';
import { ValidationError } from '@/lib/errors';
import { auditBy } from '@/lib/server/audit';
import { today } from '@/lib/format';
import { parseAmount } from '@/lib/money';
import { TARGET_METRICS, isTargetMetric, light, monthValue, redTwice, trend, type MonthFigures, type TargetMetric } from '@/lib/kpi-targets';
import type { Actor } from './actor';

const monthStart = (y: number, m: number) => new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10);

/** Månadsfigurer för de senaste 13 månaderna (innevarande månad sist) */
export async function months(companyId: number): Promise<MonthFigures[]> {
  const t = today(), y = Number(t.slice(0, 4)), mo = Number(t.slice(5, 7)) - 1;
  const from24 = monthStart(y, mo - 24);
  const sums = await sql<{ month: string; sales: number; goods: number; operating: number }[]>`SELECT to_char(v.date,'YYYY-MM') AS month,
      COALESCE(SUM(CASE WHEN l.account_number BETWEEN 3000 AND 3799 THEN l.credit - l.debit END), 0)::float8 AS sales,
      COALESCE(SUM(CASE WHEN l.account_number BETWEEN 4000 AND 4999 THEN l.debit - l.credit END), 0)::float8 AS goods,
      COALESCE(SUM(CASE WHEN l.account_number BETWEEN 3000 AND 7999 THEN l.credit - l.debit END), 0)::float8 AS operating
    FROM voucher_lines l JOIN vouchers v ON v.id = l.voucher_id WHERE v.company_id = ${companyId} AND v.date >= ${from24} AND v.date <= ${t} GROUP BY 1`;
  const out: MonthFigures[] = [];
  for (let i = 12; i >= 0; i--) {
    const start = monthStart(y, mo - i), month = start.slice(0, 7), next = monthStart(y, mo - i + 1);
    const [b] = await sql<{ receivables: number; cash: number }[]>`SELECT COALESCE(SUM(CASE WHEN l.account_number BETWEEN 1500 AND 1599 THEN l.debit - l.credit END), 0)::float8 AS receivables,
      COALESCE(SUM(CASE WHEN l.account_number BETWEEN 1900 AND 1999 THEN l.debit - l.credit END), 0)::float8 AS cash
      FROM voucher_lines l JOIN vouchers v ON v.id = l.voucher_id WHERE v.company_id = ${companyId} AND v.date < ${next}`;
    const s = sums.find((x) => x.month === month);
    const sales12 = sums.filter((x) => x.month <= month && x.month > monthStart(y, mo - i - 12).slice(0, 7)).reduce((a, x) => a + x.sales, 0);
    out.push({ month, sales: s?.sales ?? 0, goods: s?.goods ?? 0, operating: s?.operating ?? 0, receivables: b.receivables, cash: b.cash, sales12 });
  }
  return out;
}

export async function overview(companyId: number) {
  const targets = await sql<{ metric: TargetMetric; target: number }[]>`SELECT metric, target::float8 AS target FROM kpi_targets WHERE company_id = ${companyId} ORDER BY metric`;
  if (!targets.length) return { months: [] as string[], rows: [], reds: [] as string[] };
  const ms = await months(companyId);
  const rows = targets.map((tg) => {
    const values = ms.map((m) => monthValue(tg.metric, m));
    const lights = values.map((v) => light(tg.metric, v, tg.target));
    const completed = lights.slice(0, -1); // innevarande månad är inte slut
    return { metric: tg.metric, label: TARGET_METRICS[tg.metric].label, unit: TARGET_METRICS[tg.metric].unit, target: tg.target, values, lights,
      current: values[values.length - 1], currentLight: lights[lights.length - 1], lastCompleted: completed[completed.length - 1], trend: trend(tg.metric, values.slice(0, -1)), redTwice: redTwice(completed) };
  });
  return { months: ms.map((m) => m.month), rows, reds: rows.filter((r) => r.redTwice).map((r) => r.label) };
}

export async function setTarget(actor: Actor, input: Record<string, unknown>) {
  const metric = String(input.metric ?? '');
  if (!isTargetMetric(metric)) throw new ValidationError('Välj nyckeltal');
  const raw = String(input.target ?? '').trim();
  if (!raw) { await sql`DELETE FROM kpi_targets WHERE company_id = ${actor.companyId} AND metric = ${metric}`; return; }
  const v = TARGET_METRICS[metric].unit === 'kr' ? (parseAmount(raw) ?? NaN) / 100 : Number(raw.replace(',', '.').replace('%', ''));
  if (!Number.isFinite(v)) throw new ValidationError('Ange målet som ett tal');
  await sql`INSERT INTO kpi_targets (company_id, metric, target) VALUES (${actor.companyId}, ${metric}, ${v}) ON CONFLICT (company_id, metric) DO UPDATE SET target = EXCLUDED.target`;
  await auditBy(sql, actor, 'set', 'kpi_target', 0);
}
