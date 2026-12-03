import 'server-only';
import { sql } from '@/lib/db';
import { NotFoundError, ValidationError } from '@/lib/errors';
import { auditBy } from '@/lib/server/audit';
import { createVoucher } from '@/lib/server/ledger';
import { fromSigned } from '@/lib/ledger-lines';
import { parseAmount } from '@/lib/money';
import { addDays, today } from '@/lib/format';
import { GIFT_LABELS, birthFromPnr, giftBenefit, upcomingOccasions, type Gift, type GiftKind } from '@/lib/staff-gifts';
import { addExtraToRun, draftRuns, paidByRef } from './pay-extras';
import { date, int, str } from './input';
import type { Actor } from './actor';

const KINDS: GiftKind[] = ['christmas', 'jubilee', 'memorial'];
export const GIFT_ACCOUNT = 7690;

export async function overview(companyId: number) {
  const t = today();
  const [emps, gifts, paid, runs] = await Promise.all([
    sql<{ id: number; name: string; personal_number: string; start: string | null; active: boolean }[]>`SELECT id, first_name || ' ' || last_name AS name, personal_number, to_char(employment_start,'YYYY-MM-DD') AS start, active
      FROM employees WHERE company_id = ${companyId} ORDER BY last_name, first_name`,
    sql<{ id: number; employee_id: number; kind: GiftKind; given_on: string; amount: number; description: string; voucher_id: number | null; at_termination: boolean }[]>`SELECT id, employee_id, kind, to_char(given_on,'YYYY-MM-DD') AS given_on,
      amount::float8 AS amount, description, voucher_id, at_termination FROM staff_gifts WHERE company_id = ${companyId} ORDER BY given_on DESC, id DESC`,
    paidByRef(companyId, 'gift'),
    draftRuns(companyId),
  ]);
  const asGift = (g: (typeof gifts)[number]): Gift => ({ id: g.id, kind: g.kind, givenOn: g.given_on, amount: g.amount, atTermination: g.at_termination });
  const rows = gifts.map((g) => {
    const earlier = gifts.filter((x) => x.employee_id === g.employee_id && x.id !== g.id && (x.given_on < g.given_on || (x.given_on === g.given_on && x.id < g.id))).map(asGift);
    const b = giftBenefit(asGift(g), earlier, emps.find((e) => e.id === g.employee_id)?.start);
    return { ...g, employee: emps.find((e) => e.id === g.employee_id)?.name ?? '', ...b, onPayroll: paid.get(String(g.id))?.period ?? null };
  });
  const active = emps.filter((e) => e.active);
  return {
    rows, runs, employees: active.map((e) => ({ id: e.id, name: e.name })),
    upcoming: upcomingOccasions(active.map((e) => ({ id: e.id, name: e.name, birth: birthFromPnr(e.personal_number), start: e.start })), t, addDays(t, 90)),
    benefitTotal: rows.filter((r) => r.given_on.slice(0, 4) === t.slice(0, 4)).reduce((a, r) => a + r.benefit, 0),
  };
}

export async function addGift(actor: Actor, input: Record<string, unknown>) {
  const employeeId = int(input, 'employee_id', 'Anställd');
  const kind = str(input, 'kind') as GiftKind;
  if (!KINDS.includes(kind)) throw new ValidationError('Ogiltig typ av gåva');
  const amount = parseAmount(str(input, 'amount'));
  if (amount == null || amount <= 0) throw new ValidationError('Ange gåvans värde inklusive moms');
  const givenOn = date(input, 'given_on', 'Datum');
  const description = str(input, 'description', { max: 300 });
  const book = input.book === 'on' || input.book === '1';
  const atTermination = kind === 'memorial' && (input.at_termination === 'on' || input.at_termination === '1');
  const payAccount = book ? int(input, 'pay_account', 'Betalkonto') : 0;
  if (book && (payAccount < 1000 || payAccount > 2999)) throw new ValidationError('Betalkontot ska vara ett balanskonto (1000–2999)');
  return sql.begin(async (tx) => {
    const [e] = await tx<{ name: string }[]>`SELECT first_name || ' ' || last_name AS name FROM employees WHERE id = ${employeeId} AND company_id = ${actor.companyId}`;
    if (!e) throw new NotFoundError('Den anställda');
    let voucherId: number | null = null;
    if (book) {
      // Moms på personalgåvor är inte avdragsgill – hela beloppet är kostnad
      const v = await createVoucher(tx, { actor, date: givenOn, description: `${GIFT_LABELS[kind]} till ${e.name}`, sourceType: 'staff_gift',
        lines: fromSigned([{ account: GIFT_ACCOUNT, amount }, { account: payAccount, amount: -amount }]) });
      voucherId = v.id;
    }
    const [g] = await tx<{ id: number }[]>`INSERT INTO staff_gifts (company_id, employee_id, kind, given_on, amount, description, voucher_id, at_termination)
      VALUES (${actor.companyId}, ${employeeId}, ${kind}, ${givenOn}, ${amount}, ${description}, ${voucherId}, ${atTermination}) RETURNING id`;
    await auditBy(tx, actor, 'create', 'staff_gift', g.id, { kind, amount });
    return g.id;
  });
}

/** Gåva över gränsen: marknadsvärdet läggs som förmån på lönekörningen */
export async function addBenefit(actor: Actor, giftId: number, input: Record<string, unknown>) {
  const runId = int(input, 'run_id', 'Lönekörning');
  const o = await overview(actor.companyId);
  const g = o.rows.find((r) => r.id === giftId);
  if (!g) throw new NotFoundError('Gåvan');
  if (g.benefit <= 0) throw new ValidationError('Gåvan är skattefri');
  await addExtraToRun(actor.companyId, { kind: 'gift', ref: String(giftId), employeeId: g.employee_id, runId, once: true, item: { type: 'benefit', description: `${GIFT_LABELS[g.kind]} ${g.given_on} (förmån)`, amount: g.benefit } });
  await auditBy(sql, actor, 'gift_benefit', 'payroll_run', runId, { gift_id: giftId, amount: g.benefit });
}
