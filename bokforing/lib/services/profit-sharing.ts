import 'server-only';
import { sql } from '@/lib/db';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors';
import { auditBy } from '@/lib/server/audit';
import { createVoucher } from '@/lib/server/ledger';
import { fromSigned } from '@/lib/ledger-lines';
import { parseAmount } from '@/lib/money';
import { ALLOC_ACCOUNT, FOUNDATION_DEBT, PAYROLL_TAX, TAX_ACCOUNT, TAX_DEBT, allocation, distribute, type Plan } from '@/lib/profit-sharing';
import { date, int, str } from './input';
import type { Actor } from './actor';

type PlanRow = { foundation_name: string; foundation_orgnr: string; percent: number; threshold: number; max_per_employee: number | null; distribution: 'equal' | 'hours'; conditions: string };
const toPlan = (p: PlanRow): Plan => ({ percent: p.percent, threshold: p.threshold, maxPerEmployee: p.max_per_employee, distribution: p.distribution });

async function employees(companyId: number) {
  return sql<{ id: number; name: string }[]>`SELECT id, first_name || ' ' || last_name AS name FROM employees WHERE company_id = ${companyId} AND active ORDER BY last_name, first_name`;
}

export async function overview(companyId: number) {
  const [[plan], allocs, emps] = await Promise.all([
    sql<PlanRow[]>`SELECT foundation_name, foundation_orgnr, percent::float8 AS percent, threshold::float8 AS threshold, max_per_employee::float8 AS max_per_employee, distribution, conditions
      FROM profit_foundation_plans WHERE company_id = ${companyId}`,
    sql<{ id: number; year: number; profit: number; amount: number; payroll_tax: number; shares: { id: number; name: string; amount: number }[]; voucher_id: number | null; paid_on: string | null; paid_voucher_id: number | null }[]>`
      SELECT id, year, profit::float8 AS profit, amount::float8 AS amount, payroll_tax::float8 AS payroll_tax, shares, voucher_id, to_char(paid_on,'YYYY-MM-DD') AS paid_on, paid_voucher_id
      FROM profit_foundation_allocations WHERE company_id = ${companyId} ORDER BY year DESC`,
    employees(companyId),
  ]);
  return { plan: plan ?? null, allocations: [...allocs], employees: [...emps], unpaid: allocs.filter((a) => !a.paid_on).reduce((s, a) => s + a.amount, 0), rate: PAYROLL_TAX };
}

export async function savePlan(actor: Actor, input: Record<string, unknown>) {
  const name = str(input, 'foundation_name', { required: true, label: 'Stiftelsens namn', max: 200 });
  const percent = Number(str(input, 'percent').replace(',', '.'));
  if (!Number.isFinite(percent) || percent <= 0 || percent > 100) throw new ValidationError('Andelen ska vara mellan 0 och 100 %');
  const threshold = parseAmount(str(input, 'threshold') || '0') ?? 0;
  if (threshold < 0) throw new ValidationError('Tröskeln kan inte vara negativ');
  const max = str(input, 'max_per_employee') ? parseAmount(str(input, 'max_per_employee')) : null;
  if (max != null && max <= 0) throw new ValidationError('Taket per anställd måste vara större än noll');
  const distribution = str(input, 'distribution') === 'hours' ? 'hours' : 'equal';
  await sql`INSERT INTO profit_foundation_plans (company_id, foundation_name, foundation_orgnr, percent, threshold, max_per_employee, distribution, conditions)
    VALUES (${actor.companyId}, ${name}, ${str(input, 'foundation_orgnr', { max: 20 })}, ${percent}, ${threshold}, ${max}, ${distribution}, ${str(input, 'conditions', { max: 2000 })})
    ON CONFLICT (company_id) DO UPDATE SET foundation_name = EXCLUDED.foundation_name, foundation_orgnr = EXCLUDED.foundation_orgnr, percent = EXCLUDED.percent,
      threshold = EXCLUDED.threshold, max_per_employee = EXCLUDED.max_per_employee, distribution = EXCLUDED.distribution, conditions = EXCLUDED.conditions`;
  await auditBy(sql, actor, 'save', 'profit_foundation_plan', actor.companyId, { percent, distribution });
}

/** Förhandsberäkning för formuläret */
export async function preview(companyId: number, profit: number, hours: Record<number, number>) {
  const o = await overview(companyId);
  if (!o.plan) return null;
  const a = allocation(toPlan(o.plan), profit, o.employees.length);
  return { ...a, shares: distribute(a.amount, o.employees.map((e) => ({ ...e, hours: hours[e.id] ?? 0 })), o.plan.distribution) };
}

/** Bokslut: avsättningen och den särskilda löneskatten bokförs som kostnad och skuld */
export async function allocate(actor: Actor, input: Record<string, unknown>) {
  const year = int(input, 'year', 'År');
  if (year < 2000 || year > 2100) throw new ValidationError('Ogiltigt år');
  const profit = parseAmount(str(input, 'profit'));
  if (profit == null) throw new ValidationError('Ange resultatet före avsättning');
  const d = date(input, 'date', 'Bokföringsdatum');
  return sql.begin(async (tx) => {
    const [p] = await tx<PlanRow[]>`SELECT foundation_name, foundation_orgnr, percent::float8 AS percent, threshold::float8 AS threshold, max_per_employee::float8 AS max_per_employee, distribution, conditions
      FROM profit_foundation_plans WHERE company_id = ${actor.companyId}`;
    if (!p) throw new ValidationError('Spara villkoren för vinstandelsstiftelsen först');
    const emps = await tx<{ id: number; name: string }[]>`SELECT id, first_name || ' ' || last_name AS name FROM employees WHERE company_id = ${actor.companyId} AND active ORDER BY last_name, first_name`;
    if (!emps.length) throw new ValidationError('Det finns inga aktiva anställda');
    const a = allocation(toPlan(p), profit, emps.length);
    if (a.amount <= 0) throw new ValidationError('Resultatet når inte upp till tröskeln – ingen avsättning');
    const hours = emps.map((e) => { const h = Number(str(input, `hours_${e.id}`) || 0); if (!Number.isFinite(h) || h < 0) throw new ValidationError('Ogiltigt antal timmar'); return { ...e, hours: h }; });
    const shares = distribute(a.amount, hours, p.distribution);
    const [row] = await tx<{ id: number }[]>`INSERT INTO profit_foundation_allocations (company_id, year, profit, amount, payroll_tax, shares)
      VALUES (${actor.companyId}, ${year}, ${profit}, ${a.amount}, ${a.tax}, ${tx.json(shares)}) ON CONFLICT (company_id, year) DO NOTHING RETURNING id`;
    if (!row) throw new ConflictError(`Avsättningen för ${year} är redan gjord`);
    for (const [n, name] of [[ALLOC_ACCOUNT, 'Övriga personalkostnader'], [TAX_ACCOUNT, 'Särskild löneskatt'], [TAX_DEBT, 'Beräknad särskild löneskatt'], [FOUNDATION_DEBT, 'Övriga upplupna kostnader']] as const)
      await tx`INSERT INTO accounts (company_id, number, name) VALUES (${actor.companyId}, ${n}, ${name}) ON CONFLICT DO NOTHING`;
    const v = await createVoucher(tx, { actor, date: d, description: `Avsättning till ${p.foundation_name} för ${year} med särskild löneskatt`,
      lines: fromSigned([{ account: ALLOC_ACCOUNT, amount: a.amount }, { account: FOUNDATION_DEBT, amount: -a.amount }, { account: TAX_ACCOUNT, amount: a.tax }, { account: TAX_DEBT, amount: -a.tax }]),
      sourceType: 'profit_foundation', sourceId: row.id });
    await tx`UPDATE profit_foundation_allocations SET voucher_id = ${v.id} WHERE id = ${row.id}`;
    await auditBy(tx, actor, 'allocate', 'profit_foundation', row.id, { year, amount: a.amount, tax: a.tax });
    return a;
  });
}

export async function pay(actor: Actor, id: number, input: Record<string, unknown>) {
  const d = date(input, 'paid_on', 'Betaldatum');
  return sql.begin(async (tx) => {
    const [a] = await tx<{ amount: number; year: number; paid_on: string | null; voucher_id: number | null }[]>`SELECT amount::float8 AS amount, year, paid_on, voucher_id FROM profit_foundation_allocations
      WHERE id = ${id} AND company_id = ${actor.companyId} FOR UPDATE`;
    if (!a) throw new NotFoundError('Avsättningen');
    if (a.paid_on) throw new ConflictError('Avsättningen är redan betald');
    const [p] = await tx<{ foundation_name: string }[]>`SELECT foundation_name FROM profit_foundation_plans WHERE company_id = ${actor.companyId}`;
    const v = await createVoucher(tx, { actor, date: d, description: `Inbetalning till ${p?.foundation_name ?? 'vinstandelsstiftelsen'} för ${a.year}`,
      lines: fromSigned([{ account: FOUNDATION_DEBT, amount: a.amount }, { account: 1930, amount: -a.amount }]), sourceType: 'profit_foundation', sourceId: id });
    await tx`UPDATE profit_foundation_allocations SET paid_on = ${d}, paid_voucher_id = ${v.id} WHERE id = ${id}`;
    await auditBy(tx, actor, 'pay', 'profit_foundation', id, { voucher: v.id });
  });
}

export async function unpaidCount(companyId: number) {
  const [r] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM profit_foundation_allocations WHERE company_id = ${companyId} AND paid_on IS NULL`;
  return r.n;
}
