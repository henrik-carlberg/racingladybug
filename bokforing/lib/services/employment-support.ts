import 'server-only';
import { sql } from '@/lib/db';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors';
import { auditBy } from '@/lib/server/audit';
import { createVoucher } from '@/lib/server/ledger';
import { fromSigned } from '@/lib/ledger-lines';
import { parseAmount } from '@/lib/money';
import { today } from '@/lib/format';
import { SUPPORT_INCOME, SUPPORT_LABELS, SUPPORT_RECEIVABLE, daysLeft, supportForMonth, supportMonths, type SupportKind } from '@/lib/employment-support';
import { date, int, str } from './input';
import type { Actor } from './actor';

const KINDS = Object.keys(SUPPORT_LABELS) as SupportKind[];

async function ensureAccounts(companyId: number) {
  await sql`INSERT INTO accounts (company_id, number, name) VALUES (${companyId}, ${SUPPORT_RECEIVABLE}, 'Andra kortfristiga fordringar'), (${companyId}, ${SUPPORT_INCOME}, 'Erhållna bidrag och ersättningar för personal') ON CONFLICT DO NOTHING`;
}

export async function overview(companyId: number) {
  const t = today();
  const month = t.slice(0, 7);
  const [supports, claims] = await Promise.all([
    sql<{ id: number; employee_id: number; name: string; kind: SupportKind; decision_ref: string; percent: number; cost_cap: number | null; monthly_max: number | null; from: string; to: string }[]>`
      SELECT s.id, s.employee_id, e.first_name || ' ' || e.last_name AS name, s.kind, s.decision_ref, s.percent::float8 AS percent, s.cost_cap::float8 AS cost_cap, s.monthly_max::float8 AS monthly_max,
        to_char(s.period_from,'YYYY-MM-DD') AS from, to_char(s.period_to,'YYYY-MM-DD') AS to
      FROM employment_supports s JOIN employees e ON e.id = s.employee_id WHERE s.company_id = ${companyId} ORDER BY s.period_to DESC, s.id DESC`,
    sql<{ id: number; support_id: number; period: string; base: number; amount: number; voucher_id: number | null; paid_on: string | null; paid_voucher_id: number | null }[]>`
      SELECT id, support_id, period, base::float8 AS base, amount::float8 AS amount, voucher_id, to_char(paid_on,'YYYY-MM-DD') AS paid_on, paid_voucher_id
      FROM employment_support_claims WHERE company_id = ${companyId} ORDER BY period`,
  ]);
  const empIds = [...new Set(supports.map((s) => s.employee_id))];
  const costs = empIds.length ? await sql<{ employee_id: number; period: string; cost: number }[]>`
    SELECT p.employee_id, r.period, sum(p.gross_cash + p.employer_fee)::float8 AS cost FROM payslips p JOIN payroll_runs r ON r.id = p.run_id
    WHERE r.company_id = ${companyId} AND r.status = 'booked' AND p.employee_id IN ${sql(empIds)} GROUP BY p.employee_id, r.period` : [];
  const rows = supports.map((s) => {
    const sup = { percent: s.percent, costCap: s.cost_cap, monthlyMax: s.monthly_max, from: s.from, to: s.to };
    const months = supportMonths(s.from, s.to).filter((m) => m <= month).map((m) => {
      const cost = costs.find((c) => c.employee_id === s.employee_id && c.period === m)?.cost ?? 0;
      const claim = claims.find((c) => c.support_id === s.id && c.period === m) ?? null;
      return { month: m, cost, amount: claim ? claim.amount : supportForMonth(sup, m, cost), claim };
    });
    const left = daysLeft(s.to, t);
    return { ...s, label: SUPPORT_LABELS[s.kind], months, left, ending: left >= 0 && left <= 30,
      claimable: months.filter((m) => !m.claim && m.cost > 0 && m.amount > 0 && m.month < month).length,
      claimed: claims.filter((c) => c.support_id === s.id).reduce((a, c) => a + c.amount, 0),
      unpaid: claims.filter((c) => c.support_id === s.id && !c.paid_on).reduce((a, c) => a + c.amount, 0) };
  });
  return { rows, todo: rows.reduce((a, r) => a + r.claimable + (r.ending ? 1 : 0), 0) };
}

/** Att göra: månader att rekvirera och beslut som löper ut inom 30 dagar */
export async function todoCount(companyId: number) {
  const [{ n }] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM employment_supports WHERE company_id = ${companyId} AND period_to >= CURRENT_DATE - interval '13 months'`;
  return n ? (await overview(companyId)).todo : 0;
}

export async function addSupport(actor: Actor, input: Record<string, unknown>) {
  const employeeId = int(input, 'employee_id', 'Anställd');
  const kind = str(input, 'kind') as SupportKind;
  if (!KINDS.includes(kind)) throw new ValidationError('Ogiltig typ av stöd');
  const percent = Number(str(input, 'percent').replace(',', '.'));
  if (!Number.isFinite(percent) || percent <= 0 || percent > 100) throw new ValidationError('Procent ska vara mellan 0 och 100');
  const opt = (k: string, label: string) => { const v = str(input, k); if (!v) return null; const o = parseAmount(v); if (o == null || o <= 0) throw new ValidationError(`${label}: ogiltigt belopp`); return o; };
  const costCap = opt('cost_cap', 'Tak för lönekostnad');
  const monthlyMax = opt('monthly_max', 'Högsta stöd per månad');
  const from = date(input, 'period_from', 'Från');
  const to = date(input, 'period_to', 'Till');
  if (to < from) throw new ValidationError('Slutdatum före startdatum');
  const [e] = await sql`SELECT 1 FROM employees WHERE id = ${employeeId} AND company_id = ${actor.companyId}`;
  if (!e) throw new NotFoundError('Den anställda');
  const [s] = await sql<{ id: number }[]>`INSERT INTO employment_supports (company_id, employee_id, kind, decision_ref, percent, cost_cap, monthly_max, period_from, period_to)
    VALUES (${actor.companyId}, ${employeeId}, ${kind}, ${str(input, 'decision_ref', { max: 100 })}, ${percent}, ${costCap}, ${monthlyMax}, ${from}, ${to}) RETURNING id`;
  await auditBy(sql, actor, 'create', 'employment_support', s.id, { kind, percent });
  return s.id;
}

/** Rekvirera en månad: stödet bokförs som fordran mot intäkt */
export async function claim(actor: Actor, supportId: number, month: string) {
  if (!/^\d{4}-\d{2}$/.test(month)) throw new ValidationError('Ogiltig månad');
  const o = await overview(actor.companyId);
  const s = o.rows.find((r) => r.id === supportId);
  if (!s) throw new NotFoundError('Beslutet');
  const m = s.months.find((x) => x.month === month);
  if (!m) throw new ValidationError('Månaden ingår inte i beslutet');
  if (m.claim) throw new ConflictError('Månaden är redan rekvirerad');
  if (m.cost <= 0 || m.amount <= 0) throw new ValidationError('Ingen bokförd lön för månaden');
  await ensureAccounts(actor.companyId);
  return sql.begin(async (tx) => {
    const [c] = await tx<{ id: number }[]>`INSERT INTO employment_support_claims (company_id, support_id, period, base, amount) VALUES (${actor.companyId}, ${supportId}, ${month}, ${m.cost}, ${m.amount})
      ON CONFLICT (support_id, period) DO NOTHING RETURNING id`;
    if (!c) throw new ConflictError('Månaden är redan rekvirerad');
    const v = await createVoucher(tx, { actor, date: today(), description: `${s.label} ${month}, ${s.name}${s.decision_ref ? ` (${s.decision_ref})` : ''}`.slice(0, 300), sourceType: 'employment_support',
      lines: fromSigned([{ account: SUPPORT_RECEIVABLE, amount: m.amount }, { account: SUPPORT_INCOME, amount: -m.amount }]) });
    await tx`UPDATE employment_support_claims SET voucher_id = ${v.id} WHERE id = ${c.id}`;
    await auditBy(tx, actor, 'claim', 'employment_support', supportId, { month, amount: m.amount });
    return m.amount;
  });
}

/** Arbetsförmedlingen har betalat ut: fordran regleras mot bankkontot */
export async function markPaid(actor: Actor, claimId: number, input: Record<string, unknown>) {
  const paidOn = date(input, 'paid_on', 'Datum');
  const account = int(input, 'account', 'Konto');
  if (account < 1900 || account > 1999) throw new ValidationError('Ange ett bankkonto (19xx)');
  return sql.begin(async (tx) => {
    const [c] = await tx<{ amount: number; period: string; paid_on: string | null }[]>`SELECT amount::float8 AS amount, period, paid_on FROM employment_support_claims WHERE id = ${claimId} AND company_id = ${actor.companyId} FOR UPDATE`;
    if (!c) throw new NotFoundError('Rekvisitionen');
    if (c.paid_on) throw new ConflictError('Rekvisitionen är redan betald');
    const v = await createVoucher(tx, { actor, date: paidOn, description: `Anställningsstöd ${c.period} utbetalt`, sourceType: 'employment_support',
      lines: fromSigned([{ account, amount: c.amount }, { account: SUPPORT_RECEIVABLE, amount: -c.amount }]) });
    await tx`UPDATE employment_support_claims SET paid_on = ${paidOn}, paid_voucher_id = ${v.id} WHERE id = ${claimId}`;
    await auditBy(tx, actor, 'paid', 'employment_support_claim', claimId, { amount: c.amount });
  });
}
