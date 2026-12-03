import 'server-only';
import { sql, type Tx } from '@/lib/db';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors';
import { createVoucher } from '@/lib/server/ledger';
import { auditBy, changes } from '@/lib/server/audit';
import { emit } from '@/lib/server/events';
import { recomputeSlip } from '@/lib/server/payroll';
import { fromSigned } from '@/lib/ledger-lines';
import { payrollBookingLines, type PayItem, type PayItemType } from '@/lib/payroll';
import { buildAgiXml } from '@/lib/agi';
import { agiId, normalizePersonalNumber } from '@/lib/validate';
import type { Actor } from './actor';
import { releaseForRun, syncRun } from './profit-share';
import { EXTRA_KINDS, syncExtras } from './pay-extras';
import { arr, bool, date, has, int, list, optInt, str, type Page } from './input';

// ---------- Anställda ----------

export interface EmployeeOut {
  id: number; object: 'employee'; first_name: string; last_name: string; personal_number: string; email: string;
  address: string; postal_code: string; city: string; bank_clearing: string; bank_account: string;
  employment_start: string | null; employment_end: string | null; monthly_salary: number;
  tax_mode: 'table' | 'percent'; tax_table: number | null; tax_column: number; tax_percent: number | null;
  fee_override: number | null; active: boolean; vacation_days: number; hours_per_week: number; created_at: string;
  car_benefit: number; pension_percent: number; vacation_rule: 'same' | 'percent'; employment_form: string; title: string; id06: string;
  pension_plan: 'custom' | 'itp1' | 'itp2' | 'saf_lo'; agreement_id: number | null; salary_sacrifice: number;
}

const ECOLS = () => sql`id, 'employee' AS object, first_name, last_name, personal_number, email, address, postal_code, city,
  bank_clearing, bank_account, to_char(employment_start,'YYYY-MM-DD') AS employment_start, to_char(employment_end,'YYYY-MM-DD') AS employment_end,
  monthly_salary, tax_mode, tax_table, tax_column, tax_percent::float8 AS tax_percent, fee_override::float8 AS fee_override, active, vacation_days, hours_per_week::float8 AS hours_per_week, created_at,
  car_benefit, pension_percent::float8 AS pension_percent, vacation_rule, employment_form, title, id06, pension_plan, agreement_id, salary_sacrifice`;

export async function getEmployee(companyId: number, id: number): Promise<EmployeeOut> {
  const [e] = await sql<EmployeeOut[]>`SELECT ${ECOLS()} FROM employees WHERE id = ${id} AND company_id = ${companyId}`;
  if (!e) throw new NotFoundError('Den anställda');
  return e;
}

export async function listEmployees(companyId: number, p: Page) {
  const rows = await sql<EmployeeOut[]>`SELECT ${ECOLS()} FROM employees WHERE company_id = ${companyId}
    ${p.startingAfter ? sql`AND id > ${p.startingAfter}` : sql``} ORDER BY id LIMIT ${p.limit + 1}`;
  return list([...rows], p);
}

function num(input: Record<string, unknown>, k: string, label: string): number | null {
  const v = input[k];
  if (v == null || v === '') return null;
  const n = Number(String(v).replace(',', '.'));
  if (!Number.isFinite(n)) throw new ValidationError(`${label} måste vara ett tal`);
  return n;
}

function readEmployee(input: Record<string, unknown>, cur?: EmployeeOut) {
  const f: Record<string, unknown> = {};
  const want = (k: string) => !cur || has(input, k);
  for (const k of ['first_name', 'last_name', 'email', 'address', 'postal_code', 'city', 'bank_clearing', 'bank_account']) {
    if (want(k)) f[k] = str(input, k, { required: k === 'first_name' || k === 'last_name', label: k === 'first_name' ? 'Förnamn' : k === 'last_name' ? 'Efternamn' : k });
  }
  if (want('personal_number')) {
    const p = normalizePersonalNumber(str(input, 'personal_number', { required: true, label: 'Personnummer' }));
    if (!p) throw new ValidationError('Ogiltigt personnummer');
    f.personal_number = p;
  }
  if (want('employment_start')) f.employment_start = date(input, 'employment_start', 'Anställd från', false) || null;
  if (want('employment_end')) f.employment_end = date(input, 'employment_end', 'Anställd till', false) || null;
  if (want('monthly_salary')) {
    const s = optInt(input, 'monthly_salary', 'Månadslön (öre)') ?? 0;
    if (s < 0) throw new ValidationError('Ogiltig månadslön');
    f.monthly_salary = s;
  }
  if (want('tax_mode')) f.tax_mode = str(input, 'tax_mode') === 'percent' ? 'percent' : 'table';
  if (want('tax_table')) f.tax_table = optInt(input, 'tax_table', 'Skattetabell');
  if (want('tax_column')) f.tax_column = optInt(input, 'tax_column', 'Kolumn') ?? 1;
  if (want('tax_percent')) f.tax_percent = num(input, 'tax_percent', 'Skattesats');
  if (want('fee_override')) f.fee_override = num(input, 'fee_override', 'Arbetsgivaravgift');
  if (want('active')) f.active = has(input, 'active') ? bool(input, 'active') : true;
  if (has(input, 'vacation_days') && input.vacation_days !== '') { const v = optInt(input, 'vacation_days', 'Semesterdagar'); if (v == null || v < 0 || v > 60) throw new ValidationError('Ogiltigt antal semesterdagar'); f.vacation_days = v; }
  if (has(input, 'hours_per_week') && input.hours_per_week !== '') { const h = num(input, 'hours_per_week', 'Arbetstid'); if (h == null || h <= 0 || h > 60) throw new ValidationError('Ogiltig arbetstid'); f.hours_per_week = h; }
  if (has(input, 'car_benefit') && input.car_benefit !== '') { const v = optInt(input, 'car_benefit', 'Bilförmån (öre/mån)'); if (v == null || v < 0) throw new ValidationError('Ogiltig bilförmån'); f.car_benefit = v; }
  if (has(input, 'pension_percent') && input.pension_percent !== '') { const v = num(input, 'pension_percent', 'Tjänstepension'); if (v == null || v < 0 || v > 50) throw new ValidationError('Tjänstepension 0–50 %'); f.pension_percent = v; }
  if (has(input, 'pension_plan')) { const v = str(input, 'pension_plan') || 'custom'; if (!['custom', 'itp1', 'itp2', 'saf_lo'].includes(v)) throw new ValidationError('Ogiltig pensionsplan'); f.pension_plan = v; }
  if (has(input, 'agreement_id')) f.agreement_id = optInt(input, 'agreement_id', 'Kollektivavtal') || null;
  if (has(input, 'salary_sacrifice') && input.salary_sacrifice !== '') { const v = optInt(input, 'salary_sacrifice', 'Löneväxling (öre/mån)'); if (v == null || v < 0) throw new ValidationError('Ogiltig löneväxling'); f.salary_sacrifice = v; }
  if (has(input, 'vacation_rule')) f.vacation_rule = str(input, 'vacation_rule') === 'percent' ? 'percent' : 'same';
  if (has(input, 'employment_form')) { const v = str(input, 'employment_form') || 'tillsvidare'; if (!['tillsvidare', 'visstid', 'provanstallning', 'timanstalld'].includes(v)) throw new ValidationError('Ogiltig anställningsform'); f.employment_form = v; }
  if (has(input, 'title')) f.title = str(input, 'title');
  if (has(input, 'id06')) f.id06 = str(input, 'id06').replace(/\s/g, '').slice(0, 30);
  const m = { ...cur, ...f } as Record<string, unknown>;
  if (m.tax_mode === 'table' && (!m.tax_table || (m.tax_table as number) < 29 || (m.tax_table as number) > 42)) throw new ValidationError('Ange skattetabell (29–42)');
  if (m.tax_mode === 'percent' && (m.tax_percent == null || (m.tax_percent as number) < 0 || (m.tax_percent as number) > 100)) throw new ValidationError('Ange skattesats i procent');
  if (m.tax_column != null && ((m.tax_column as number) < 1 || (m.tax_column as number) > 7)) throw new ValidationError('Kolumn måste vara 1–7');
  return f;
}

async function ownAgreement(tx: Tx, companyId: number, id: unknown) {
  if (id == null) return;
  const [a] = await tx`SELECT 1 FROM collective_agreements WHERE id = ${Number(id)} AND company_id = ${companyId}`;
  if (!a) throw new ValidationError('Kollektivavtalet finns inte');
}

export async function createEmployee(actor: Actor, input: Record<string, unknown>, db?: Tx): Promise<EmployeeOut> {
  const f = readEmployee(input);
  const run = async (tx: Tx) => {
    await ownAgreement(tx, actor.companyId, f.agreement_id);
    const [{ id }] = await tx<{ id: number }[]>`INSERT INTO employees ${tx({ ...f, company_id: actor.companyId })} RETURNING id`;
    const [e] = await tx<EmployeeOut[]>`SELECT ${ECOLS()} FROM employees WHERE id = ${id}`;
    await auditBy(tx, actor, 'create', 'employee', id);
    await emit(tx, actor.companyId, 'employee.created', e);
    return e;
  };
  return db ? run(db) : sql.begin(run);
}

export async function updateEmployee(actor: Actor, id: number, input: Record<string, unknown>, db?: Tx): Promise<EmployeeOut> {
  const [cur] = await (db ?? sql)<EmployeeOut[]>`SELECT ${ECOLS()} FROM employees WHERE id = ${id} AND company_id = ${actor.companyId}`;
  if (!cur) throw new NotFoundError('Den anställda');
  const f = readEmployee(input, cur);
  const run = async (tx: Tx) => {
    await ownAgreement(tx, actor.companyId, f.agreement_id);
    if (Object.keys(f).length) await tx`UPDATE employees SET ${tx(f)} WHERE id = ${id} AND company_id = ${actor.companyId}`;
    const [e] = await tx<EmployeeOut[]>`SELECT ${ECOLS()} FROM employees WHERE id = ${id}`;
    await auditBy(tx, actor, 'update', 'employee', id, { changes: changes(cur as unknown as Record<string, unknown>, f) });
    await emit(tx, actor.companyId, 'employee.updated', e);
    return e;
  };
  return db ? run(db) : sql.begin(run);
}

// ---------- Lönekörningar ----------

export interface PayslipOut {
  id: number; object: 'payslip'; employee_id: number; employee_name: string; items: PayItem[];
  gross_cash: number; benefits: number; tax: number; net_deductions: number; reimbursements: number; net_pay: number;
  employer_fee_rate: number; employer_fee: number;
}
export interface PayrollRunOut {
  id: number; object: 'payroll_run'; period: string; payment_date: string; status: 'draft' | 'booked';
  voucher_id: number | null; booked_at: string | null; created_at: string;
  totals: { gross_cash: number; benefits: number; tax: number; employer_fee: number; net_pay: number };
  payslips: PayslipOut[];
}

async function fetchRun(db: Tx | typeof sql, companyId: number, id: number): Promise<PayrollRunOut> {
  const [r] = await db<Omit<PayrollRunOut, 'payslips' | 'totals'>[]>`
    SELECT id, 'payroll_run' AS object, period, to_char(payment_date,'YYYY-MM-DD') AS payment_date, status, voucher_id, booked_at, created_at
    FROM payroll_runs WHERE id = ${id} AND company_id = ${companyId}`;
  if (!r) throw new NotFoundError('Lönekörningen');
  const slips = await db<PayslipOut[]>`
    SELECT p.id, 'payslip' AS object, p.employee_id, e.first_name || ' ' || e.last_name AS employee_name, p.items, p.gross_cash, p.benefits,
      p.tax, p.net_deductions, p.reimbursements, p.net_pay, p.employer_fee_rate::float8 AS employer_fee_rate, p.employer_fee
    FROM payslips p JOIN employees e ON e.id = p.employee_id WHERE p.run_id = ${id} ORDER BY e.last_name, e.first_name`;
  const sum = (k: keyof PayslipOut) => slips.reduce((s, p) => s + (p[k] as number), 0);
  return {
    ...r, payslips: [...slips],
    totals: { gross_cash: sum('gross_cash'), benefits: sum('benefits'), tax: sum('tax'), employer_fee: sum('employer_fee'), net_pay: sum('net_pay') },
  };
}
export const getPayrollRun = (companyId: number, id: number) => fetchRun(sql, companyId, id);

export async function listPayrollRuns(companyId: number, p: Page) {
  const rows = await sql<{ id: number }[]>`SELECT id FROM payroll_runs WHERE company_id = ${companyId}
    ${p.startingAfter ? sql`AND id > ${p.startingAfter}` : sql``} ORDER BY id LIMIT ${p.limit + 1}`;
  const res = list([...rows], p);
  return { ...res, data: await Promise.all(res.data.map((r) => getPayrollRun(companyId, r.id))) };
}

const defaultItems = (salary: number, car = 0, sacrifice = 0): PayItem[] => [
  ...(salary ? [{ type: 'salary' as const, description: 'Månadslön', amount: salary }] : []),
  ...(car ? [{ type: 'benefit' as const, description: 'Bilförmån', amount: Number(car) }] : []),
  ...(Number(sacrifice) && salary ? [{ type: 'salary' as const, description: 'Löneväxling till tjänstepension', amount: -Math.min(Number(sacrifice), salary), code: 'sacrifice' as const }] : []),
];

export async function createPayrollRun(actor: Actor, input: Record<string, unknown>) {
  const period = str(input, 'period', { required: true, label: 'Period' });
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) throw new ValidationError('Ange period som ÅÅÅÅ-MM');
  const paymentDate = date(input, 'payment_date', 'Utbetalningsdag');
  if (!paymentDate.startsWith(period)) throw new ValidationError('Utbetalningsdatumet måste ligga i redovisningsperioden (AGI redovisas per utbetalningsmånad)');
  return sql.begin(async (tx) => {
    const exists = await tx`SELECT 1 FROM payroll_runs WHERE company_id = ${actor.companyId} AND period = ${period}`;
    if (exists.length) throw new ConflictError(`Det finns redan en lönekörning för ${period}`);
    const [{ id }] = await tx<{ id: number }[]>`INSERT INTO payroll_runs (company_id, period, payment_date) VALUES (${actor.companyId}, ${period}, ${paymentDate}) RETURNING id`;
    const emps = await tx<{ id: number; monthly_salary: number; car_benefit: number; salary_sacrifice: number }[]>`
      SELECT id, monthly_salary, car_benefit, salary_sacrifice FROM employees WHERE company_id = ${actor.companyId} AND active
        AND (employment_end IS NULL OR employment_end >= ${period + '-01'}) ORDER BY last_name`;
    for (const e of emps) {
      const [p] = await tx<{ id: number }[]>`INSERT INTO payslips (run_id, employee_id, items, employer_fee_rate)
        VALUES (${id}, ${e.id}, ${tx.json(defaultItems(e.monthly_salary, e.car_benefit, e.salary_sacrifice) as never)}, 0) RETURNING id`;
      await recomputeSlip(tx, p.id);
    }
    await auditBy(tx, actor, 'create', 'payroll_run', id, { period });
    const out = await fetchRun(tx, actor.companyId, id);
    await emit(tx, actor.companyId, 'payroll_run.created', out);
    return out;
  });
}

async function assertDraft(tx: Tx, companyId: number, runId: number) {
  const [r] = await tx<{ status: string }[]>`SELECT status FROM payroll_runs WHERE id = ${runId} AND company_id = ${companyId} FOR UPDATE`;
  if (!r) throw new NotFoundError('Lönekörningen');
  if (r.status !== 'draft') throw new ConflictError('Lönekörningen är bokförd och kan inte ändras');
}

const TYPES: PayItemType[] = ['salary', 'benefit', 'net_deduction', 'reimbursement'];

export function parseItems(input: Record<string, unknown>): PayItem[] {
  return arr(input, 'items', 'Lönerader').map((r) => {
    const type = str(r, 'type') as PayItemType;
    if (!TYPES.includes(type)) throw new ValidationError(`Ogiltig lönearttyp: ${type}`);
    const description = str(r, 'description') || 'Rad';
    const amount = int(r, 'amount', `Belopp (öre) på raden "${description}"`);
    if (type !== 'salary' && amount < 0) throw new ValidationError(`Negativt belopp är bara tillåtet för lönerader ("${description}")`);
    const item: PayItem = { type, description, amount };
    const code = str(r, 'code');
    if (code === 'agreement' || code === 'sacrifice' || code === 'vacation' || code === 'loan' || code === 'garnishment' || code === 'final' || code === 'tantiem' || (EXTRA_KINDS as string[]).includes(code)) item.code = code as PayItem['code'];
    if (type === 'reimbursement') item.account = optInt(r, 'account', 'Konto') ?? 5800;
    return item;
  });
}

export async function updatePayslip(actor: Actor, runId: number, slipId: number, input: Record<string, unknown>) {
  const items = parseItems(input);
  return sql.begin(async (tx) => {
    await assertDraft(tx, actor.companyId, runId);
    const r = await tx<{ employee_id: number }[]>`UPDATE payslips SET items = ${tx.json(items as never)} WHERE id = ${slipId} AND run_id = ${runId} RETURNING employee_id`;
    if (!r.length) throw new NotFoundError('Lönespecen');
    // Tas medarbetarlånets rader bort från lönespecen gäller inte heller avdraget i lånet (det kan läggas in igen)
    if (!items.some((i) => i.code === 'loan')) await dropLoanInstallments(tx, runId, r[0].employee_id);
    if (!items.some((i) => i.code === 'final')) await undoFinalPay(tx, runId, r[0].employee_id);
    await syncRun(tx, runId, r[0].employee_id, items);
    await syncExtras(tx, runId, r[0].employee_id, items);
    if (!items.some((i) => i.code === 'garnishment')) await tx`DELETE FROM garnishment_deductions d USING wage_garnishments g WHERE g.id = d.garnishment_id AND d.run_id = ${runId} AND g.employee_id = ${r[0].employee_id}`;
    await recomputeSlip(tx, slipId);
    await auditBy(tx, actor, 'update', 'payslip', slipId);
    return fetchRun(tx, actor.companyId, runId);
  });
}

export async function addEmployeeToRun(actor: Actor, runId: number, employeeId: number) {
  return sql.begin(async (tx) => {
    await assertDraft(tx, actor.companyId, runId);
    const [e] = await tx<{ id: number; monthly_salary: number; car_benefit: number; salary_sacrifice: number }[]>`SELECT id, monthly_salary, car_benefit, salary_sacrifice FROM employees WHERE id = ${employeeId} AND company_id = ${actor.companyId}`;
    if (!e) throw new ValidationError('Den anställda finns inte');
    const [p] = await tx<{ id: number }[]>`INSERT INTO payslips (run_id, employee_id, items, employer_fee_rate)
      VALUES (${runId}, ${e.id}, ${tx.json(defaultItems(e.monthly_salary, e.car_benefit, e.salary_sacrifice) as never)}, 0) ON CONFLICT DO NOTHING RETURNING id`;
    if (p) await recomputeSlip(tx, p.id);
    await auditBy(tx, actor, 'add', 'payslip', p?.id);
    return fetchRun(tx, actor.companyId, runId);
  });
}

export async function removePayslip(actor: Actor, runId: number, slipId: number) {
  return sql.begin(async (tx) => {
    await assertDraft(tx, actor.companyId, runId);
    const [d] = await tx<{ employee_id: number }[]>`DELETE FROM payslips WHERE id = ${slipId} AND run_id = ${runId} RETURNING employee_id`;
    if (d) {
      await dropLoanInstallments(tx, runId, d.employee_id);
      await undoFinalPay(tx, runId, d.employee_id);
      await syncRun(tx, runId, d.employee_id, null);
      await syncExtras(tx, runId, d.employee_id, null);
      await tx`DELETE FROM garnishment_deductions x USING wage_garnishments g WHERE g.id = x.garnishment_id AND x.run_id = ${runId} AND g.employee_id = ${d.employee_id}`;
    }
    await auditBy(tx, actor, 'remove', 'payslip', slipId);
    return fetchRun(tx, actor.companyId, runId);
  });
}

export async function deletePayrollRun(actor: Actor, runId: number) {
  await sql.begin(async (tx) => {
    await assertDraft(tx, actor.companyId, runId);
    for (const f of await tx<{ employee_id: number }[]>`SELECT employee_id FROM final_pays WHERE run_id = ${runId}`) await undoFinalPay(tx, runId, f.employee_id);
    await tx`DELETE FROM payroll_runs WHERE id = ${runId}`;
    await auditBy(tx, actor, 'delete', 'payroll_run', runId);
  });
  return { id: runId, object: 'payroll_run', deleted: true };
}

/** Räknar om alla lönespecar och bokför lönekörningen på utbetalningsdagen */
export async function bookPayrollRun(actor: Actor, runId: number) {
  return sql.begin(async (tx) => {
    await assertDraft(tx, actor.companyId, runId);
    const [r] = await tx<{ period: string; payment_date: string }[]>`SELECT period, to_char(payment_date,'YYYY-MM-DD') AS payment_date FROM payroll_runs WHERE id = ${runId}`;
    const slips = await tx<{ id: number; items: PayItem[] }[]>`SELECT id, items FROM payslips WHERE run_id = ${runId}`;
    if (slips.length === 0) throw new ValidationError('Lönekörningen saknar lönespecifikationer');
    const calcs = [];
    for (const s of slips) calcs.push({ calc: await recomputeSlip(tx, s.id), items: s.items });
    // Tjänstepension (premien betalas mot försäkringsbolagets faktura, 2990) och särskild löneskatt (2514)
    const [pen] = await tx<{ premium: number; slp: number; ins: number }[]>`SELECT COALESCE(SUM(pension), 0)::bigint AS premium, COALESCE(SUM(pension_tax), 0)::bigint AS slp, COALESCE(SUM(insurance), 0)::bigint AS ins FROM payslips WHERE run_id = ${runId}`;
    const pensionLines = Number(pen.premium) || Number(pen.ins) ? fromSigned([
      ...(Number(pen.premium) ? [{ account: 7411, amount: Number(pen.premium) }, { account: 2990, amount: -Number(pen.premium), description: 'Upplupen pensionspremie' },
        { account: 7533, amount: Number(pen.slp) }, { account: 2514, amount: -Number(pen.slp) }] : []),
      // Avtalsförsäkringar via Fora (AGS, TFA, TGL m.fl.)
      ...(Number(pen.ins) ? [{ account: 7570, amount: Number(pen.ins) }, { account: 2990, amount: -Number(pen.ins), description: 'Upplupna avtalsförsäkringar (Fora)' }] : []),
    ]) : [];
    if (pensionLines.length) for (const [n, name] of [[7411, 'Premier för kollektiva pensionsförsäkringar'], [7533, 'Särskild löneskatt för pensionskostnader'], [2514, 'Beräknad särskild löneskatt på pensionskostnader'], [2990, 'Övriga upplupna kostnader och förutbetalda intäkter'], [7570, 'Premier för arbetsmarknadsförsäkringar']] as const)
      await tx`INSERT INTO accounts (company_id, number, name) VALUES (${actor.companyId}, ${n}, ${name}) ON CONFLICT DO NOTHING`;
    // Avtalad ränta på medarbetarlån som dras på nettolönen. Avdraget i lånet ska stämma med lönespecens rader.
    const inst = await tx<{ employee_id: number; deduction: number; benefit: number }[]>`SELECT l.employee_id, SUM(i.amortization + i.interest)::float8 AS deduction, SUM(i.benefit)::float8 AS benefit
      FROM employee_loan_installments i JOIN employee_loans l ON l.id = i.loan_id WHERE i.run_id = ${runId} GROUP BY l.employee_id`;
    const slipEmp = await tx<{ employee_id: number; items: PayItem[] }[]>`SELECT employee_id, items FROM payslips WHERE run_id = ${runId}`;
    for (const x of inst) {
      const its = slipEmp.find((p) => p.employee_id === x.employee_id)?.items ?? [];
      const sum = (t: string) => its.filter((i) => i.code === 'loan' && i.type === t).reduce((a, i) => a + Number(i.amount), 0);
      if (sum('net_deduction') !== x.deduction || sum('benefit') !== x.benefit) throw new ValidationError('Medarbetarlånets rader på lönespecen stämmer inte med lånet – återställ raderna eller ta bort dem och lägg in lånet igen');
    }
    // Löneutmätningen ska stämma med lönespecens rad (annars redovisas fel belopp till Kronofogden)
    const garn = await tx<{ employee_id: number; amount: number }[]>`SELECT g.employee_id, SUM(d.amount)::float8 AS amount FROM garnishment_deductions d JOIN wage_garnishments g ON g.id = d.garnishment_id
      WHERE d.run_id = ${runId} GROUP BY g.employee_id`;
    for (const x of garn) {
      const its = slipEmp.find((p) => p.employee_id === x.employee_id)?.items ?? [];
      if (its.filter((i) => i.code === 'garnishment' && i.type === 'net_deduction').reduce((a, i) => a + Number(i.amount), 0) !== x.amount)
        throw new ValidationError('Löneutmätningens rad på lönespecen stämmer inte med beslutet – återställ raden eller ta bort den och lägg in utmätningen igen');
    }
    const [li] = await tx<{ interest: number }[]>`SELECT COALESCE(SUM(interest), 0)::float8 AS interest FROM employee_loan_installments WHERE run_id = ${runId}`;
    const loanLines = li.interest ? fromSigned([{ account: 1610, amount: li.interest }, { account: 8310, amount: -li.interest, description: 'Ränta på lån till anställda' }]) : [];
    const v = await createVoucher(tx, {
      actor, date: r.payment_date, description: `Lön ${r.period}`, lines: [...payrollBookingLines(calcs), ...pensionLines, ...loanLines], sourceType: 'payroll', sourceId: runId, series: 'L',
    });
    await releaseForRun(tx, actor, runId, r.payment_date);
    await tx`UPDATE payroll_runs SET status = 'booked', voucher_id = ${v.id}, booked_by = ${actor.userId}, booked_at = now() WHERE id = ${runId}`;
    await auditBy(tx, actor, 'book', 'payroll_run', runId);
    const out = await fetchRun(tx, actor.companyId, runId);
    await emit(tx, actor.companyId, 'payroll_run.booked', out);
    return out;
  });
}

/** AGI-fil (XML) för en bokförd lönekörnings redovisningsperiod */
export async function buildAgiForRun(actor: Actor, runId: number): Promise<{ filename: string; xml: string }> {
  const [run] = await sql<{ period: string; status: string }[]>`SELECT period, status FROM payroll_runs WHERE id = ${runId} AND company_id = ${actor.companyId}`;
  if (!run) throw new NotFoundError('Lönekörningen');
  if (run.status !== 'booked') throw new ConflictError('Lönekörningen måste bokföras innan AGI kan skapas');
  const [company] = await sql<{ orgnr: string; company_type: 'AB' | 'EF' | 'HB' | 'KB'; phone: string }[]>`SELECT orgnr, company_type, phone FROM companies WHERE id = ${actor.companyId}`;
  if (!company.phone) throw new ValidationError('Ange telefonnummer under Inställningar – det krävs som kontaktuppgift i AGI');
  const [user] = await sql<{ name: string; email: string }[]>`SELECT name, email FROM users WHERE id = ${actor.userId}`;
  // Expertskatt: den skattefria fjärdedelen redovisas inte; SINK-skatt redovisas i egen ruta
  const slips = await sql<{ personal_number: string; gross: number; benefits: number; tax: number; sink: number; fee: number }[]>`
    SELECT e.personal_number, SUM(p.gross_cash - p.tax_exempt_cash)::bigint AS gross, SUM(p.benefits - p.tax_exempt_benefits)::bigint AS benefits,
      SUM(p.tax) FILTER (WHERE p.tax_kind <> 'sink')::bigint AS tax, SUM(p.tax) FILTER (WHERE p.tax_kind = 'sink')::bigint AS sink, SUM(p.employer_fee)::bigint AS fee
    FROM payslips p JOIN employees e ON e.id = p.employee_id JOIN payroll_runs r ON r.id = p.run_id
    WHERE r.company_id = ${actor.companyId} AND r.period = ${run.period} AND r.status = 'booked'
    GROUP BY e.personal_number ORDER BY e.personal_number`;
  const ownerPnr = company.company_type === 'EF'
    ? (Number(company.orgnr.slice(0, 2)) > new Date().getFullYear() % 100 ? '19' : '20') + company.orgnr.replace(/\D/g, '')
    : undefined;
  const xml = buildAgiXml({
    period: run.period,
    employer: { agId: agiId(company.orgnr, company.company_type, ownerPnr), contactName: user.name, contactPhone: company.phone, contactEmail: user.email },
    individuals: slips.map((s) => ({ personalNumber: s.personal_number, specNumber: 1, grossCash: Number(s.gross), benefits: Number(s.benefits), tax: Number(s.tax ?? 0), sinkTax: Number(s.sink ?? 0) })),
    totalEmployerFees: slips.reduce((a, s) => a + Number(s.fee), 0),
    totalTax: slips.reduce((a, s) => a + Number(s.tax ?? 0) + Number(s.sink ?? 0), 0),
    programName: 'Bokforing',
  });
  return { filename: `AGI_${run.period}.xml`, xml };
}

async function dropLoanInstallments(tx: Tx, runId: number, employeeId: number) {
  await tx`DELETE FROM employee_loan_installments i USING employee_loans l WHERE l.id = i.loan_id AND i.run_id = ${runId} AND l.employee_id = ${employeeId}`;
}

/** Slutlönen följer lönespecen: tas raderna, lönespecen eller lönekörningen bort återställs anställningen så att slutlönen kan räknas om */
async function undoFinalPay(tx: Tx, runId: number, employeeId: number) {
  const r = await tx`DELETE FROM final_pays WHERE run_id = ${runId} AND employee_id = ${employeeId} RETURNING employee_id`;
  if (r.length) await tx`UPDATE employees SET active = true, employment_end = NULL WHERE id = ${employeeId}`;
}
