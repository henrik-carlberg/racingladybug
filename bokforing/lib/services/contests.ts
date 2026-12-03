import 'server-only';
import { sql } from '@/lib/db';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors';
import { auditBy } from '@/lib/server/audit';
import { createVoucher } from '@/lib/server/ledger';
import { fromSigned } from '@/lib/ledger-lines';
import { parseAmount } from '@/lib/money';
import { today } from '@/lib/format';
import { bool, date, int, optInt, str } from './input';
import type { Actor } from './actor';
import { AUDIENCE_LABELS, LOTTERY_LABELS, costAccount, lotteryStatus, mustReport, type Audience } from '@/lib/contests';

export async function overview(companyId: number) {
  const [contests, prizes, employees] = await Promise.all([
    sql<{ id: number; name: string; audience: Audience; skill: boolean; purchase_required: boolean; starts_on: string; ends_on: string }[]>`
      SELECT id, name, audience, skill, purchase_required, to_char(starts_on,'YYYY-MM-DD') AS starts_on, to_char(ends_on,'YYYY-MM-DD') AS ends_on FROM contests WHERE company_id = ${companyId} ORDER BY starts_on DESC, id DESC`,
    sql<{ id: number; contest_id: number; winner: string; pnr: string; employee_id: number | null; description: string; value: number; awarded_on: string; voucher_id: number | null; reported_on: string | null }[]>`
      SELECT id, contest_id, winner, pnr, employee_id, description, value::float8 AS value, to_char(awarded_on,'YYYY-MM-DD') AS awarded_on, voucher_id, to_char(reported_on,'YYYY-MM-DD') AS reported_on
      FROM contest_prizes WHERE company_id = ${companyId} ORDER BY awarded_on DESC, id DESC`,
    sql<{ id: number; name: string }[]>`SELECT id, first_name || ' ' || last_name AS name FROM employees WHERE company_id = ${companyId} AND active ORDER BY last_name, first_name`,
  ]);
  const key = (p: { employee_id: number | null; pnr: string; winner: string }) => (p.employee_id ? `e${p.employee_id}` : p.pnr ? `p${p.pnr}` : `n${p.winner.toLowerCase()}`);
  const totals = new Map<string, number>();
  for (const p of prizes) { const k = `${key(p)}:${p.awarded_on.slice(0, 4)}`; totals.set(k, (totals.get(k) ?? 0) + p.value); }
  const rows = prizes.map((p) => {
    const yearTotal = totals.get(`${key(p)}:${p.awarded_on.slice(0, 4)}`) ?? 0;
    const report = mustReport({ employee: !!p.employee_id, yearTotal });
    return { ...p, contest: contests.find((c) => c.id === p.contest_id)?.name ?? '', yearTotal, report, toReport: report && !p.reported_on };
  });
  return {
    contests: contests.map((c) => { const status = lotteryStatus({ skill: c.skill, purchaseRequired: c.purchase_required }); return { ...c, audienceLabel: AUDIENCE_LABELS[c.audience], status, statusLabel: LOTTERY_LABELS[status], prizes: rows.filter((p) => p.contest_id === c.id) }; }),
    prizes: rows, employees: [...employees],
  };
}

export async function addContest(actor: Actor, input: Record<string, unknown>) {
  const name = str(input, 'name', { required: true, label: 'Tävling', max: 200 });
  const audience = str(input, 'audience') as Audience;
  if (!['customers', 'employees', 'public'].includes(audience)) throw new ValidationError('Välj vilka som deltar');
  const start = date(input, 'starts_on', 'Startar'), end = date(input, 'ends_on', 'Slutar');
  if (end < start) throw new ValidationError('Slutdatum före startdatum');
  const skill = bool(input, 'skill'), purchase = bool(input, 'purchase_required');
  const [r] = await sql<{ id: number }[]>`INSERT INTO contests (company_id, name, audience, skill, purchase_required, starts_on, ends_on) VALUES (${actor.companyId}, ${name}, ${audience}, ${skill}, ${purchase}, ${start}, ${end}) RETURNING id`;
  await auditBy(sql, actor, 'create', 'contest', r.id, { audience, skill, purchase });
  return lotteryStatus({ skill, purchaseRequired: purchase });
}

export async function addPrize(actor: Actor, contestId: number, input: Record<string, unknown>, opts: { payroll: boolean }) {
  const description = str(input, 'description', { required: true, label: 'Pris', max: 200 });
  const value = parseAmount(str(input, 'value'));
  if (value == null || value <= 0) throw new ValidationError('Ange prisets marknadsvärde');
  const awarded = date(input, 'awarded_on', 'Utdelat');
  const pnr = str(input, 'pnr', { max: 13 }).replace(/\D/g, '');
  if (pnr && pnr.length !== 12) throw new ValidationError('Personnummer anges med tolv siffror');
  const book = bool(input, 'book');
  const bank = book ? int(input, 'bank_account', 'Bankkonto') : 0;
  if (book && (bank < 1900 || bank > 1999)) throw new ValidationError('Välj ett bankkonto (19xx)');
  return sql.begin(async (tx) => {
    const [c] = await tx<{ name: string; audience: Audience }[]>`SELECT name, audience FROM contests WHERE id = ${contestId} AND company_id = ${actor.companyId} FOR UPDATE`;
    if (!c) throw new NotFoundError('Tävlingen');
    let employeeId: number | null = null, winner = str(input, 'winner', { max: 200 });
    if (c.audience === 'employees') {
      if (!opts.payroll) throw new ValidationError('Priser till anställda är förmåner och kräver behörighet för lön');
      employeeId = int(input, 'employee_id', 'Anställd');
      const [e] = await tx<{ name: string }[]>`SELECT first_name || ' ' || last_name AS name FROM employees WHERE id = ${employeeId} AND company_id = ${actor.companyId}`;
      if (!e) throw new NotFoundError('Den anställda');
      winner = e.name;
    } else if (!winner) throw new ValidationError('Ange vinnaren');
    const [row] = await tx<{ id: number }[]>`INSERT INTO contest_prizes (company_id, contest_id, winner, pnr, employee_id, description, value, awarded_on)
      VALUES (${actor.companyId}, ${contestId}, ${winner}, ${pnr}, ${employeeId}, ${description}, ${value}, ${awarded}) RETURNING id`;
    if (book) {
      const acc = costAccount(!!employeeId);
      await tx`INSERT INTO accounts (company_id, number, name) VALUES (${actor.companyId}, ${acc}, ${employeeId ? 'Övriga personalkostnader (priser)' : 'Reklam och PR (tävlingspriser)'}) ON CONFLICT DO NOTHING`;
      const v = await createVoucher(tx, { actor, date: awarded, description: `Tävlingspris ${c.name}: ${description} till ${winner}`, lines: fromSigned([{ account: acc, amount: value }, { account: bank, amount: -value }]), sourceType: 'contest_prize', sourceId: row.id });
      await tx`UPDATE contest_prizes SET voucher_id = ${v.id} WHERE id = ${row.id}`;
    }
    const key = employeeId ? tx`employee_id = ${employeeId}` : pnr ? tx`pnr = ${pnr}` : tx`employee_id IS NULL AND pnr = '' AND lower(winner) = lower(${winner})`;
    const [{ total }] = await tx<{ total: number }[]>`SELECT COALESCE(sum(value), 0)::float8 AS total FROM contest_prizes WHERE company_id = ${actor.companyId} AND extract(year FROM awarded_on) = ${Number(awarded.slice(0, 4))} AND ${key}`;
    await auditBy(tx, actor, 'create', 'contest_prize', row.id, { value });
    return { employee: !!employeeId, report: mustReport({ employee: !!employeeId, yearTotal: total }), total };
  });
}

export async function markReported(actor: Actor, prizeId: number, input: Record<string, unknown>) {
  const d = date(input, 'reported_on', 'Redovisat');
  const r = await sql`UPDATE contest_prizes SET reported_on = ${d} WHERE id = ${prizeId} AND company_id = ${actor.companyId} AND reported_on IS NULL RETURNING id`;
  if (!r.length) throw new ConflictError('Priset finns inte eller är redan redovisat');
  await auditBy(sql, actor, 'reported', 'contest_prize', prizeId, { date: d });
}

/** Att göra: priser som ska redovisas i arbetsgivardeklarationen men inte är markerade */
export async function todoCount(companyId: number) {
  return (await overview(companyId)).prizes.filter((p) => p.toReport).length;
}
