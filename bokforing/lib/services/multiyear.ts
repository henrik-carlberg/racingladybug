import 'server-only';
import { sql } from '@/lib/db';
import { NotFoundError, ValidationError } from '@/lib/errors';
import { auditBy } from '@/lib/server/audit';
import { today } from '@/lib/format';
import { parseAmount } from '@/lib/money';
import { project, type Base, type YearAssumption } from '@/lib/multiyear';
import type { Actor } from './actor';
import { str } from './input';

export const YEARS = 5;

/** Utgångsläget: senaste 12 månaderna ur bokföringen och antalet aktiva anställda */
export async function base(companyId: number): Promise<Base & { avgSalary: number; grossMargin: number }> {
  const t = today();
  const [m] = await sql<{ revenue: number; goods: number; personnel: number; other: number; depreciation: number; salaries: number }[]>`SELECT
      COALESCE(SUM(CASE WHEN l.account_number BETWEEN 3000 AND 3999 THEN l.credit - l.debit END), 0)::float8 AS revenue,
      COALESCE(SUM(CASE WHEN l.account_number BETWEEN 4000 AND 4999 THEN l.debit - l.credit END), 0)::float8 AS goods,
      COALESCE(SUM(CASE WHEN l.account_number BETWEEN 7000 AND 7699 THEN l.debit - l.credit END), 0)::float8 AS personnel,
      COALESCE(SUM(CASE WHEN l.account_number BETWEEN 5000 AND 6999 OR l.account_number BETWEEN 7700 AND 7799 OR l.account_number BETWEEN 7900 AND 7999 THEN l.debit - l.credit END), 0)::float8 AS other,
      COALESCE(SUM(CASE WHEN l.account_number BETWEEN 7800 AND 7899 THEN l.debit - l.credit END), 0)::float8 AS depreciation,
      COALESCE(SUM(CASE WHEN l.account_number BETWEEN 7000 AND 7399 THEN l.debit - l.credit END), 0)::float8 AS salaries
    FROM voucher_lines l JOIN vouchers v ON v.id = l.voucher_id WHERE v.company_id = ${companyId} AND v.date > ${t}::date - 365 AND v.date <= ${t}`;
  const [{ n }] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM employees WHERE company_id = ${companyId} AND active AND (employment_end IS NULL OR employment_end >= ${t})`;
  const r = (x: number) => Math.round(x);
  return { revenue: r(m.revenue), goods: r(m.goods), personnel: r(m.personnel), other: r(m.other), depreciation: r(m.depreciation), employees: n,
    avgSalary: n ? r(m.salaries / n / 12) : 0, grossMargin: m.revenue > 0 ? Math.round(((m.revenue - m.goods) / m.revenue) * 1000) / 10 : 0 };
}

export function defaults(b: Awaited<ReturnType<typeof base>>): YearAssumption[] {
  return Array.from({ length: YEARS }, () => ({ growth: 5, grossMargin: b.grossMargin || 50, employees: b.employees, monthlySalary: b.avgSalary || 3500000, otherGrowth: 2, investment: 0, depYears: 5 }));
}

export async function overview(companyId: number, planId?: number) {
  const b = await base(companyId);
  const plans = await sql<{ id: number; name: string; assumptions: YearAssumption[] }[]>`SELECT id, name, assumptions FROM multiyear_plans WHERE company_id = ${companyId} ORDER BY name`;
  const current = plans.find((p) => p.id === planId) ?? null;
  const assumptions = current?.assumptions ?? defaults(b);
  return { base: b, plans: plans.map((p) => ({ id: p.id, name: p.name, rows: project(b, p.assumptions) })), current, assumptions, rows: project(b, assumptions) };
}

const num = (v: unknown, label: string, min: number, max: number) => {
  const n = Number(String(v ?? '').replace(',', '.').replace('%', '').trim());
  if (!Number.isFinite(n) || n < min || n > max) throw new ValidationError(`Ogiltigt värde för ${label}`);
  return n;
};
const kr = (v: unknown, label: string) => { const s = String(v ?? '').trim(); if (!s) return 0; const a = parseAmount(s); if (a == null || a < 0) throw new ValidationError(`Ogiltigt belopp för ${label}`); return a; };

export async function save(actor: Actor, input: Record<string, unknown>) {
  const name = str(input, 'name', { required: true, label: 'Namn på scenariot', max: 100 });
  const years: YearAssumption[] = Array.from({ length: YEARS }, (_, i) => {
    const k = (f: string) => input[`${f}_${i + 1}`];
    return { growth: num(k('growth'), `tillväxt år ${i + 1}`, -100, 1000), grossMargin: num(k('gross'), `bruttomarginal år ${i + 1}`, -100, 100), employees: num(k('employees'), `anställda år ${i + 1}`, 0, 100000),
      monthlySalary: kr(k('salary'), `månadslön år ${i + 1}`), otherGrowth: num(k('other'), `övriga kostnader år ${i + 1}`, -100, 1000), investment: kr(k('investment'), `investering år ${i + 1}`), depYears: num(k('depyears') ?? 5, `avskrivningstid år ${i + 1}`, 1, 50) };
  });
  const [p] = await sql<{ id: number }[]>`INSERT INTO multiyear_plans ${sql({ company_id: actor.companyId, name, assumptions: sql.json(years as never), created_by: actor.userId })}
    ON CONFLICT (company_id, name) DO UPDATE SET assumptions = EXCLUDED.assumptions RETURNING id`;
  await auditBy(sql, actor, 'save', 'multiyear_plan', p.id);
  return p.id;
}

export async function remove(actor: Actor, id: number) {
  const r = await sql`DELETE FROM multiyear_plans WHERE id = ${id} AND company_id = ${actor.companyId} RETURNING id`;
  if (!r.length) throw new NotFoundError('Scenariot');
}
