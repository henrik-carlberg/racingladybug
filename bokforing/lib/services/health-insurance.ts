import 'server-only';
import { sql } from '@/lib/db';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors';
import { auditBy } from '@/lib/server/audit';
import { createVoucher } from '@/lib/server/ledger';
import { fromSigned } from '@/lib/ledger-lines';
import { parseAmount } from '@/lib/money';
import { HEALTH_SHARE, healthBenefit } from '@/lib/pay-benefits';
import { addExtraToRun, draftRuns, paidByRef } from './pay-extras';
import { date, int, str } from './input';
import type { Actor } from './actor';

export const PREMIUM_ACCOUNT = 7389;

export async function overview(companyId: number, month: string) {
  const [ins, members, emps, paid, runs] = await Promise.all([
    sql<{ id: number; insurer: string; yearly_premium: number; from: string; to: string | null }[]>`SELECT id, insurer, yearly_premium::float8 AS yearly_premium, to_char(valid_from,'YYYY-MM-DD') AS from, to_char(valid_to,'YYYY-MM-DD') AS to
      FROM health_insurances WHERE company_id = ${companyId} ORDER BY valid_from DESC, id DESC`,
    sql<{ id: number; insurance_id: number; employee_id: number; name: string; joined: string; left: string | null }[]>`SELECT m.id, m.insurance_id, m.employee_id, e.first_name || ' ' || e.last_name AS name,
      to_char(m.joined_on,'YYYY-MM-DD') AS joined, to_char(m.left_on,'YYYY-MM-DD') AS left
      FROM health_insurance_members m JOIN health_insurances i ON i.id = m.insurance_id JOIN employees e ON e.id = m.employee_id WHERE i.company_id = ${companyId} ORDER BY e.last_name, e.first_name`,
    sql<{ id: number; name: string }[]>`SELECT id, first_name || ' ' || last_name AS name FROM employees WHERE company_id = ${companyId} AND active ORDER BY last_name, first_name`,
    paidByRef(companyId, 'health'),
    draftRuns(companyId),
  ]);
  const list = ins.map((i) => {
    const ms = members.filter((m) => m.insurance_id === i.id).map((m) => {
      const benefit = healthBenefit(i.yearly_premium, month, m.joined, m.left, i.from, i.to);
      const onPayroll = paid.get(`${m.id}:${month}`)?.amount ?? 0;
      return { ...m, benefit, onPayroll, toAdd: Math.max(0, benefit - onPayroll) };
    });
    return { ...i, members: ms, monthBenefit: ms.reduce((a, m) => a + m.benefit, 0) };
  });
  return { month, share: HEALTH_SHARE, insurances: list, employees: emps, runs };
}

export async function addInsurance(actor: Actor, input: Record<string, unknown>) {
  const premium = parseAmount(str(input, 'yearly_premium'));
  if (premium == null || premium <= 0) throw new ValidationError('Ange årspremie per anställd');
  const from = date(input, 'valid_from', 'Från');
  const to = date(input, 'valid_to', 'Till', false) || null;
  if (to && to < from) throw new ValidationError('Slutdatum före startdatum');
  const [i] = await sql<{ id: number }[]>`INSERT INTO health_insurances (company_id, insurer, yearly_premium, valid_from, valid_to)
    VALUES (${actor.companyId}, ${str(input, 'insurer', { required: true, label: 'Försäkringsbolag', max: 200 })}, ${premium}, ${from}, ${to}) RETURNING id`;
  await auditBy(sql, actor, 'create', 'health_insurance', i.id, { premium });
  return i.id;
}

export async function addMember(actor: Actor, insuranceId: number, input: Record<string, unknown>) {
  const employeeId = int(input, 'employee_id', 'Anställd');
  const joined = date(input, 'joined_on', 'Från');
  const [ok] = await sql`SELECT 1 FROM health_insurances i JOIN employees e ON e.company_id = i.company_id WHERE i.id = ${insuranceId} AND i.company_id = ${actor.companyId} AND e.id = ${employeeId}`;
  if (!ok) throw new NotFoundError('Försäkringen eller den anställda');
  const r = await sql`INSERT INTO health_insurance_members (insurance_id, employee_id, joined_on) VALUES (${insuranceId}, ${employeeId}, ${joined}) ON CONFLICT (insurance_id, employee_id) DO NOTHING RETURNING id`;
  if (!r.length) throw new ConflictError('Den anställda omfattas redan av försäkringen');
  await auditBy(sql, actor, 'create', 'health_insurance_member', r[0].id, { insuranceId, employeeId });
}

export async function endMember(actor: Actor, memberId: number, input: Record<string, unknown>) {
  const left = date(input, 'left_on', 'Till');
  const r = await sql`UPDATE health_insurance_members m SET left_on = ${left} FROM health_insurances i
    WHERE m.id = ${memberId} AND i.id = m.insurance_id AND i.company_id = ${actor.companyId} AND m.joined_on <= ${left} RETURNING m.id`;
  if (!r.length) throw new ValidationError('Kunde inte avsluta – kontrollera datumet');
  await auditBy(sql, actor, 'end', 'health_insurance_member', memberId, { left });
}

/** Premien betalas: hela premien är kostnad (förmånsvärdet tas upp på lönen) */
export async function bookPremium(actor: Actor, insuranceId: number, input: Record<string, unknown>) {
  const amount = parseAmount(str(input, 'amount'));
  if (amount == null || amount <= 0) throw new ValidationError('Ange premiebelopp');
  const on = date(input, 'paid_on', 'Datum');
  const payAccount = int(input, 'pay_account', 'Betalkonto');
  if (payAccount < 1000 || payAccount > 2999) throw new ValidationError('Betalkontot ska vara ett balanskonto (1000–2999)');
  return sql.begin(async (tx) => {
    const [i] = await tx<{ insurer: string }[]>`SELECT insurer FROM health_insurances WHERE id = ${insuranceId} AND company_id = ${actor.companyId}`;
    if (!i) throw new NotFoundError('Försäkringen');
    await tx`INSERT INTO accounts (company_id, number, name) VALUES (${actor.companyId}, ${PREMIUM_ACCOUNT}, 'Övriga kostnader för förmåner') ON CONFLICT DO NOTHING`;
    const v = await createVoucher(tx, { actor, date: on, description: `Sjukvårdsförsäkring ${i.insurer}`.slice(0, 300), sourceType: 'health_insurance',
      lines: fromSigned([{ account: PREMIUM_ACCOUNT, amount }, { account: payAccount, amount: -amount }]) });
    await auditBy(tx, actor, 'premium', 'health_insurance', insuranceId, { amount });
    return v.id;
  });
}

/** Månadens förmånsvärde (60 % av premien) läggs på lönekörningen */
export async function addToRun(actor: Actor, memberId: number, month: string, input: Record<string, unknown>) {
  const runId = int(input, 'run_id', 'Lönekörning');
  const o = await overview(actor.companyId, month);
  const m = o.insurances.flatMap((i) => i.members.map((x) => ({ ...x, insurer: i.insurer }))).find((x) => x.id === memberId);
  if (!m) throw new NotFoundError('Den försäkrade');
  if (m.toAdd <= 0) throw new ConflictError(m.benefit > 0 ? 'Förmånen är redan lagd på lönen' : 'Ingen förmån för månaden');
  await addExtraToRun(actor.companyId, { kind: 'health', ref: `${memberId}:${month}`, employeeId: m.employee_id, runId, cap: m.benefit,
    item: { type: 'benefit', description: `Sjukvårdsförsäkring ${month} (${m.insurer})`.slice(0, 200), amount: m.toAdd } });
  await auditBy(sql, actor, 'health_benefit', 'payroll_run', runId, { member_id: memberId, month });
}
