import 'server-only';
import { sql } from '@/lib/db';
import { NotFoundError, ValidationError } from '@/lib/errors';
import { auditBy } from '@/lib/server/audit';
import { isModuleEnabled } from '@/lib/modules/enabled';
import { parseAmount } from '@/lib/money';
import { today } from '@/lib/format';
import { nextMonths, ym } from '@/lib/sales-forecast';
import { monthly, salaries, type Change, type Rates } from '@/lib/headcount';
import type { Actor } from './actor';
import { str } from './input';

export const LIQ_PREFIX = 'Personalplan:';
const BUDGET_ACCOUNTS = { salary: 7210, fees: 7510, pension: 7411 } as const;

export async function settings(companyId: number): Promise<Rates> {
  const [s] = await sql<Rates[]>`SELECT pension_pct::float8 AS pension_pct, vacation_pct::float8 AS vacation_pct, fee_pct::float8 AS fee_pct FROM headcount_settings WHERE company_id = ${companyId}`;
  return s ?? { pension_pct: 4.5, vacation_pct: 12, fee_pct: 31.42 };
}

export async function overview(companyId: number) {
  const t = today(), months = nextMonths(ym(t), 12);
  const staff = await sql<{ id: number; name: string; salary: number; end: string | null }[]>`SELECT id, first_name || ' ' || last_name AS name, monthly_salary::float8 AS salary, to_char(employment_end,'YYYY-MM-DD') AS end
    FROM employees WHERE company_id = ${companyId} AND active AND (employment_end IS NULL OR employment_end >= date_trunc('month', ${t}::date)) ORDER BY last_name, first_name`;
  const plan = await sql<(Change & { employee: string | null })[]>`SELECT p.id, p.kind, p.employee_id, p.title, p.amount::float8 AS amount, to_char(p.start_month,'YYYY-MM') AS month, e.first_name || ' ' || e.last_name AS employee
    FROM headcount_plan p LEFT JOIN employees e ON e.id = p.employee_id WHERE p.company_id = ${companyId} ORDER BY p.start_month, p.id`;
  const rates = await settings(companyId);
  const rows = monthly(months, staff, plan, rates);
  const years = [...new Set(months.map((m) => Number(m.slice(0, 4))))];
  const budget = new Map<string, number>();
  for (const b of await sql<{ y: number; m: number; amount: number }[]>`SELECT year AS y, month AS m, SUM(amount)::float8 AS amount FROM account_budgets WHERE company_id = ${companyId} AND account BETWEEN 7000 AND 7699 AND year IN ${sql(years)} GROUP BY 1, 2`) budget.set(`${b.y}-${String(b.m).padStart(2, '0')}`, b.amount);
  const [actual] = await sql<{ s: number }[]>`SELECT COALESCE(SUM(l.debit - l.credit), 0)::float8 AS s FROM vouchers v JOIN voucher_lines l ON l.voucher_id = v.id
    WHERE v.company_id = ${companyId} AND l.account_number BETWEEN 7000 AND 7699 AND v.date >= date_trunc('month', ${t}::date) - interval '12 months' AND v.date < date_trunc('month', ${t}::date)`;
  const last = salaries([months[11]], staff, plan)[0];
  return { months, staff, plan, rates, rows: rows.map((r) => ({ ...r, budget: budget.get(r.month) ?? null })), total: rows.reduce((s, r) => s + r.total, 0),
    baseTotal: rows.reduce((s, r) => s + r.baseTotal, 0), actual12: actual.s, endRoster: last.rows };
}

export async function addChange(actor: Actor, input: Record<string, unknown>) {
  const kind = String(input.kind ?? '');
  if (!['hire', 'leave', 'raise'].includes(kind)) throw new ValidationError('Välj typ av förändring');
  const month = String(input.start_month ?? '');
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new ValidationError('Ange månad (ÅÅÅÅ-MM)');
  let employeeId: number | null = null;
  if (String(input.employee_id ?? '')) {
    const [e] = await sql<{ id: number }[]>`SELECT id FROM employees WHERE id = ${Number(input.employee_id) || 0} AND company_id = ${actor.companyId}`;
    if (!e) throw new NotFoundError('Den anställda');
    employeeId = e.id;
  }
  const amount = String(input.amount ?? '').trim() ? parseAmount(String(input.amount)) : 0;
  if (amount == null || amount < 0) throw new ValidationError('Ogiltigt belopp');
  const title = str(input, 'title', { max: 150 });
  if (kind === 'hire' && (!amount || !title)) throw new ValidationError('Ange befattning och månadslön för nyanställningen');
  if (kind === 'leave' && !employeeId) throw new ValidationError('Välj vem som slutar');
  if (kind === 'raise' && (!amount || (!employeeId && !title))) throw new ValidationError('Ange vem som får lönehöjningen och beloppet per månad');
  const [r] = await sql<{ id: number }[]>`INSERT INTO headcount_plan ${sql({ company_id: actor.companyId, kind, employee_id: employeeId, title, amount: kind === 'leave' ? 0 : amount, start_month: `${month}-01`, created_by: actor.userId })} RETURNING id`;
  await auditBy(sql, actor, kind, 'headcount_plan', r.id, { month });
}

export async function removeChange(actor: Actor, id: number) {
  const r = await sql`DELETE FROM headcount_plan WHERE id = ${id} AND company_id = ${actor.companyId} RETURNING id`;
  if (!r.length) throw new NotFoundError('Förändringen');
}

export async function saveSettings(actor: Actor, input: Record<string, unknown>) {
  const n = (k: string, max: number) => { const v = Number(String(input[k] ?? '').replace(',', '.')); if (!Number.isFinite(v) || v < 0 || v > max) throw new ValidationError('Ogiltig procentsats'); return v; };
  const row = { company_id: actor.companyId, pension_pct: n('pension_pct', 50), vacation_pct: n('vacation_pct', 30), fee_pct: n('fee_pct', 50) };
  await sql`INSERT INTO headcount_settings ${sql(row)} ON CONFLICT (company_id) DO UPDATE SET pension_pct = EXCLUDED.pension_pct, vacation_pct = EXCLUDED.vacation_pct, fee_pct = EXCLUDED.fee_pct`;
}

/** Planen förs in i resultatbudgeten (7210 lön och semester, 7510 avgifter, 7411 pension) och förändringen mot dagens personal i likviditetsprognosen */
export async function transfer(actor: Actor) {
  const o = await overview(actor.companyId);
  const liq = await isModuleEnabled(actor.companyId, 'likviditet');
  return sql.begin(async (tx) => {
    for (const r of o.rows) {
      const y = Number(r.month.slice(0, 4)), m = Number(r.month.slice(5, 7));
      for (const [k, account] of Object.entries(BUDGET_ACCOUNTS)) {
        const amount = k === 'salary' ? r.salary + r.vacation : k === 'fees' ? r.fees : r.pension;
        await tx`INSERT INTO account_budgets (company_id, year, month, account, amount) VALUES (${actor.companyId}, ${y}, ${m}, ${account}, ${amount})
          ON CONFLICT (company_id, year, month, account) DO UPDATE SET amount = EXCLUDED.amount`;
      }
    }
    let items = 0;
    if (liq) {
      await tx`DELETE FROM liq_items WHERE company_id = ${actor.companyId} AND description LIKE ${LIQ_PREFIX + '%'}`;
      for (const r of o.rows) {
        if (!r.delta) continue;
        await tx`INSERT INTO liq_items ${tx({ company_id: actor.companyId, date: `${r.month}-25`, amount: -r.delta, description: `${LIQ_PREFIX} ${r.month} förändring mot dagens personal`, recurrence: 'none', created_by: actor.userId })}`;
        items++;
      }
    }
    await auditBy(tx, actor, 'transfer', 'headcount_plan', 0, { items });
    return { months: o.rows.length, items, liq };
  });
}
