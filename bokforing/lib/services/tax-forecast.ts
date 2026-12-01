import 'server-only';
import { sql } from '@/lib/db';
import { ValidationError } from '@/lib/errors';
import { auditBy } from '@/lib/server/audit';
import { createVoucher, fiscalYears } from '@/lib/server/ledger';
import { fromSigned } from '@/lib/ledger-lines';
import { isModuleEnabled } from '@/lib/modules/enabled';
import { parseAmount } from '@/lib/money';
import { today } from '@/lib/format';
import { DEFAULT_BASE_RATE, rates } from '@/lib/tax-interest';
import { forecast, topUp } from '@/lib/tax-forecast';
import type { Actor } from './actor';
import { prelimMonthly } from './tax-planning';
import { yearStatus } from './yearend';

export const LIQ_PREFIX = 'Fyllnadsinbetalning:';
const monthsBetween = (a: string, b: string) => (Number(b.slice(0, 4)) - Number(a.slice(0, 4))) * 12 + Number(b.slice(5, 7)) - Number(a.slice(5, 7)) + 1;

export async function overview(companyId: number, pfondPct = 0) {
  const t = today();
  const fy = (await fiscalYears(companyId)).find((y) => y.start_date <= t && y.end_date >= t);
  if (!fy) return null;
  const s = await yearStatus(companyId, fy.id);
  const monthsTotal = monthsBetween(fy.start_date, fy.end_date), monthsElapsed = Math.min(monthsTotal, monthsBetween(fy.start_date, t));
  // Budget för resten av året (månaderna efter innevarande), intäkter positiva och kostnader negativa
  const months: { y: number; m: number }[] = [];
  for (let i = monthsElapsed; i < monthsTotal; i++) { const k = Number(fy.start_date.slice(0, 4)) * 12 + Number(fy.start_date.slice(5, 7)) - 1 + i; months.push({ y: Math.floor(k / 12), m: (k % 12) + 1 }); }
  let remainingBudget: number | null = null;
  if (months.length) {
    const rows = await sql<{ y: number; m: number; result: number }[]>`SELECT year AS y, month AS m, SUM(CASE WHEN account < 4000 THEN amount ELSE -amount END)::float8 AS result
      FROM account_budgets WHERE company_id = ${companyId} AND (year * 100 + month) IN ${sql(months.map((x) => x.y * 100 + x.m))} GROUP BY 1, 2`;
    if (rows.length) remainingBudget = Math.round(rows.reduce((a, r) => a + r.result, 0));
  } else remainingBudget = 0;
  const f = forecast({ ytd: s.resultBeforeTax, remainingBudget, monthsElapsed, monthsTotal, nonDeductible: s.nonDeductible, pfondPct });
  const monthly = await prelimMonthly(companyId);
  const paid = monthly * monthsTotal;
  const [ir] = await sql<{ base_rate: number }[]>`SELECT base_rate FROM tax_interest_settings WHERE company_id = ${companyId}`;
  const low = rates(ir?.base_rate ?? DEFAULT_BASE_RATE).low / 100;
  const plan = topUp({ tax: f.tax, paid, fyEnd: fy.end_date, lowRatePct: low });
  const [{ topped }] = await sql<{ topped: number }[]>`SELECT COALESCE(SUM(l.debit), 0)::float8 AS topped FROM vouchers v JOIN voucher_lines l ON l.voucher_id = v.id
    WHERE v.company_id = ${companyId} AND v.source_type = 'tax_topup' AND l.account_number = 1630 AND v.date > ${fy.end_date}::date - 365 * 2`;
  const liq = await isModuleEnabled(companyId, 'likviditet');
  return { fy, companyType: s.companyType, ytd: s.resultBeforeTax, nonDeductible: s.nonDeductible, monthsElapsed, monthsTotal, monthly, paid, ...f, plan, lowRatePct: low, topped, liq };
}

/** Planen läggs in som utbetalningar i likviditetsprognosen (ersätter tidigare) */
export async function toLiquidity(actor: Actor, pfondPct: number) {
  if (!(await isModuleEnabled(actor.companyId, 'likviditet'))) throw new ValidationError('Likviditetsmodulen är inte aktiverad');
  const o = await overview(actor.companyId, pfondPct);
  if (!o) throw new ValidationError('Det finns inget räkenskapsår för i dag');
  return sql.begin(async (tx) => {
    await tx`DELETE FROM liq_items WHERE company_id = ${actor.companyId} AND description LIKE ${LIQ_PREFIX + '%'}`;
    for (const p of o.plan.payments) await tx`INSERT INTO liq_items ${tx({ company_id: actor.companyId, date: p.date, amount: -p.amount, description: `${LIQ_PREFIX} skatt för räkenskapsåret ${o.fy.start_date.slice(0, 4)}`, recurrence: 'none', created_by: actor.userId })}`;
    await auditBy(tx, actor, 'liquidity', 'tax_topup', 0, { n: o.plan.payments.length });
    return o.plan.payments.length;
  });
}

/** Fyllnadsinbetalning till skattekontot: debet 1630, kredit bankkontot */
export async function bookPayment(actor: Actor, input: Record<string, unknown>) {
  const amount = parseAmount(String(input.amount ?? '').trim());
  if (amount == null || amount <= 0) throw new ValidationError('Ange beloppet');
  const date = String(input.date ?? '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new ValidationError('Ange datum');
  return sql.begin(async (tx) => {
    await tx`INSERT INTO accounts (company_id, number, name) VALUES (${actor.companyId}, 1630, 'Avräkning för skatter och avgifter (skattekonto)') ON CONFLICT DO NOTHING`;
    const v = await createVoucher(tx, { actor, date, description: 'Fyllnadsinbetalning av skatt till skattekontot', lines: fromSigned([{ account: 1630, amount }, { account: 1930, amount: -amount }]), sourceType: 'tax_topup' });
    await auditBy(tx, actor, 'payment', 'tax_topup', v.id, { amount });
    return v.id;
  });
}
