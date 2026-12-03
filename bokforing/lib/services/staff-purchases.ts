import 'server-only';
import { sql } from '@/lib/db';
import { NotFoundError, ValidationError } from '@/lib/errors';
import { auditBy } from '@/lib/server/audit';
import { createVoucher } from '@/lib/server/ledger';
import { fromSigned } from '@/lib/ledger-lines';
import { parseAmount } from '@/lib/money';
import { ACC } from '@/lib/bas';
import { purchaseBenefit } from '@/lib/pay-benefits';
import type { PayItem } from '@/lib/payroll';
import { addExtraToRun, draftRuns, paidByRef } from './pay-extras';
import { bool, date, int, str } from './input';
import type { Actor } from './actor';

const VAT_ACCOUNTS: Record<number, number> = { 25: 2611, 12: 2621, 6: 2631, 0: 0 };

export async function overview(companyId: number, year: number) {
  const [emps, rows, paid, runs] = await Promise.all([
    sql<{ id: number; name: string }[]>`SELECT id, first_name || ' ' || last_name AS name FROM employees WHERE company_id = ${companyId} AND active ORDER BY last_name, first_name`,
    sql<{ id: number; employee_id: number; employee: string; bought_on: string; description: string; list_price: number; customer_discount: number; cost_price: number; paid_price: number; deduct_from_pay: boolean }[]>`
      SELECT p.id, p.employee_id, e.first_name || ' ' || e.last_name AS employee, to_char(p.bought_on,'YYYY-MM-DD') AS bought_on, p.description, p.list_price::float8 AS list_price,
        p.customer_discount::float8 AS customer_discount, p.cost_price::float8 AS cost_price, p.paid_price::float8 AS paid_price, p.deduct_from_pay
      FROM staff_purchases p JOIN employees e ON e.id = p.employee_id WHERE p.company_id = ${companyId} AND extract(year FROM p.bought_on) = ${year} ORDER BY p.bought_on DESC, p.id DESC`,
    paidByRef(companyId, 'staffbuy'),
    draftRuns(companyId),
  ]);
  const list = rows.map((p) => {
    const b = purchaseBenefit({ listPrice: p.list_price, customerDiscount: p.customer_discount, costPrice: p.cost_price, paidPrice: p.paid_price });
    const needsPayroll = b.benefit > 0 || (p.deduct_from_pay && p.paid_price > 0);
    return { ...p, ...b, needsPayroll, onPayroll: paid.get(String(p.id))?.period ?? null };
  });
  return { year, employees: emps, rows: list, runs, benefitTotal: list.reduce((a, p) => a + p.benefit, 0) };
}

export async function addPurchase(actor: Actor, input: Record<string, unknown>) {
  const employeeId = int(input, 'employee_id', 'Anställd');
  const money = (k: string, label: string, required: boolean) => { const v = str(input, k); if (!v) { if (required) throw new ValidationError(`${label} saknas`); return 0; } const o = parseAmount(v); if (o == null || o < 0) throw new ValidationError(`${label}: ogiltigt belopp`); return o; };
  const listPrice = money('list_price', 'Ordinarie pris', true);
  if (listPrice <= 0) throw new ValidationError('Ordinarie pris ska vara större än noll');
  const paidPrice = money('paid_price', 'Pris den anställda betalar', true);
  const costPrice = money('cost_price', 'Självkostnad', false);
  const disc = str(input, 'customer_discount') ? Number(str(input, 'customer_discount').replace(',', '.')) : 0;
  if (!Number.isFinite(disc) || disc < 0 || disc >= 100) throw new ValidationError('Kundrabatt ska vara 0–99 %');
  const boughtOn = date(input, 'bought_on', 'Datum');
  const description = str(input, 'description', { required: true, label: 'Vara eller tjänst', max: 300 });
  const deduct = bool(input, 'deduct_from_pay');
  const book = bool(input, 'book') && paidPrice > 0;
  const vatRate = book ? int(input, 'vat_rate', 'Momssats') : 0;
  if (book && !(vatRate in VAT_ACCOUNTS)) throw new ValidationError('Ogiltig momssats');
  const salesAccount = book ? int(input, 'sales_account', 'Intäktskonto') : 0;
  if (book && (salesAccount < 3000 || salesAccount > 3999)) throw new ValidationError('Intäktskontot ska vara ett konto i klass 3');
  const payAccount = book && !deduct ? int(input, 'pay_account', 'Betalkonto') : ACC.employeeReceivables;
  if (book && !deduct && (payAccount < 1000 || payAccount > 1999)) throw new ValidationError('Betalkontot ska vara ett tillgångskonto (1000–1999)');
  return sql.begin(async (tx) => {
    const [e] = await tx<{ name: string }[]>`SELECT first_name || ' ' || last_name AS name FROM employees WHERE id = ${employeeId} AND company_id = ${actor.companyId}`;
    if (!e) throw new NotFoundError('Den anställda');
    const [p] = await tx<{ id: number }[]>`INSERT INTO staff_purchases (company_id, employee_id, bought_on, description, list_price, customer_discount, cost_price, paid_price, deduct_from_pay)
      VALUES (${actor.companyId}, ${employeeId}, ${boughtOn}, ${description}, ${listPrice}, ${disc}, ${costPrice}, ${paidPrice}, ${deduct}) RETURNING id`;
    if (book) {
      const vat = vatRate ? Math.round((paidPrice * vatRate) / (100 + vatRate)) : 0;
      await tx`INSERT INTO accounts (company_id, number, name) VALUES (${actor.companyId}, ${salesAccount}, 'Försäljning') ON CONFLICT DO NOTHING`;
      await createVoucher(tx, { actor, date: boughtOn, description: `Personalköp ${e.name}: ${description}`.slice(0, 300), sourceType: 'staff_purchase',
        lines: fromSigned([{ account: payAccount, amount: paidPrice }, { account: salesAccount, amount: -(paidPrice - vat) }, ...(vat ? [{ account: VAT_ACCOUNTS[vatRate], amount: -vat }] : [])]) });
    }
    await auditBy(tx, actor, 'create', 'staff_purchase', p.id, { paidPrice, listPrice });
    return p.id;
  });
}

/** Förmån för rabatt utöver kundrabatt och (om valt) avdrag på nettolönen läggs på lönekörningen */
export async function addToRun(actor: Actor, purchaseId: number, input: Record<string, unknown>) {
  const runId = int(input, 'run_id', 'Lönekörning');
  const [row] = await sql<{ year: number }[]>`SELECT extract(year FROM bought_on)::int AS year FROM staff_purchases WHERE id = ${purchaseId} AND company_id = ${actor.companyId}`;
  if (!row) throw new NotFoundError('Köpet');
  const p = (await overview(actor.companyId, row.year)).rows.find((x) => x.id === purchaseId)!;
  if (!p.needsPayroll) throw new ValidationError('Köpet ger ingen förmån och dras inte på lönen');
  const benefit: PayItem | null = p.benefit > 0 ? { type: 'benefit', description: `Personalrabatt ${p.bought_on}: ${p.description}`.slice(0, 200), amount: p.benefit } : null;
  const deduction: PayItem | null = p.deduct_from_pay && p.paid_price > 0 ? { type: 'net_deduction', description: `Personalköp ${p.bought_on}: ${p.description}`.slice(0, 200), amount: p.paid_price } : null;
  const [item, ...also] = [benefit, deduction].filter((x): x is PayItem => x != null);
  await addExtraToRun(actor.companyId, { kind: 'staffbuy', ref: String(purchaseId), employeeId: p.employee_id, runId, once: true, item, also });
  await auditBy(sql, actor, 'staff_purchase_payroll', 'payroll_run', runId, { purchase_id: purchaseId, benefit: p.benefit });
}
