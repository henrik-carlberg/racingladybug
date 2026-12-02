import 'server-only';
import { sql } from '@/lib/db';
import { NotFoundError, ValidationError } from '@/lib/errors';
import { auditBy } from '@/lib/server/audit';
import { parseAmount } from '@/lib/money';
import { addDays, today } from '@/lib/format';
import { duplicateIdeas, feeIdeas, growthIdeas, realised, seatIdeas } from '@/lib/savings';
import type { Actor } from './actor';
import { str } from './input';

async function costs(companyId: number, from: string, to: string) {
  return sql<{ account: number; amount: number }[]>`SELECT l.account_number AS account, SUM(l.debit - l.credit)::float8 AS amount FROM vouchers v JOIN voucher_lines l ON l.voucher_id = v.id
    WHERE v.company_id = ${companyId} AND v.date BETWEEN ${from} AND ${to} AND l.account_number BETWEEN 4000 AND 8999 AND v.source_type IS DISTINCT FROM 'yearend' GROUP BY 1`;
}

export async function overview(companyId: number) {
  const t = today();
  const now = await costs(companyId, addDays(t, -364), t), prev = await costs(companyId, addDays(t, -729), addDays(t, -365));
  const names = new Map((await sql<{ number: number; name: string }[]>`SELECT number, name FROM accounts WHERE company_id = ${companyId} AND number BETWEEN 4000 AND 8999`).map((a) => [a.number, a.name]));
  const accounts = [...new Set([...now.map((r) => r.account), ...prev.map((r) => r.account)])];
  const rows = accounts.map((a) => ({ account: a, name: names.get(a) ?? '', now: now.find((r) => r.account === a)?.amount ?? 0, prev: prev.find((r) => r.account === a)?.amount ?? 0 }));
  const subs = await sql<{ id: number; name: string; account: number; cost: number; period_months: number; seats: number; seats_used: number }[]>`SELECT id, name, account, cost::float8 AS cost, period_months, seats, seats_used FROM supplier_subscriptions WHERE company_id = ${companyId} AND status = 'active'`;
  const subRows = subs.map((s) => ({ id: s.id, name: s.name, account: s.account, yearly: Math.round(s.cost * 12 / s.period_months), seats: s.seats, used: s.seats_used, category: String(s.account) }));
  const ideas = [...feeIdeas(rows), ...seatIdeas(subRows), ...duplicateIdeas(subRows), ...growthIdeas(rows)];
  const actions = await sql<{ id: number; title: string; account: number | null; baseline: number; target: number; responsible: string; start: string; status: string; note: string }[]>`
    SELECT id, title, account, baseline::float8 AS baseline, target::float8 AS target, responsible, to_char(start_date,'YYYY-MM-DD') AS start, status, note FROM savings_actions WHERE company_id = ${companyId} ORDER BY status = 'open' DESC, id DESC`;
  const withResult = await Promise.all(actions.map(async (a) => {
    if (!a.account) return { ...a, actual: null as number | null, months: 0 };
    const months = Math.max(0, Math.floor((Date.parse(t) - Date.parse(a.start)) / (30.44 * 864e5)));
    const [{ c }] = await sql<{ c: number }[]>`SELECT COALESCE(SUM(l.debit - l.credit), 0)::float8 AS c FROM vouchers v JOIN voucher_lines l ON l.voucher_id = v.id WHERE v.company_id = ${companyId} AND l.account_number = ${a.account} AND v.date >= ${a.start} AND v.date <= ${t}`;
    return { ...a, actual: realised(a.baseline, c, months), months };
  }));
  return { ideas, potential: ideas.reduce((s, i) => s + i.potential, 0), actions: withResult, target: actions.filter((a) => a.status !== 'dropped').reduce((s, a) => s + a.target, 0) };
}

export async function addAction(actor: Actor, input: Record<string, unknown>) {
  const account = String(input.account ?? '') ? Number(input.account) : null;
  if (account != null && (!Number.isInteger(account) || account < 3000 || account > 8999)) throw new ValidationError('Ogiltigt konto');
  const target = String(input.target ?? '').trim() ? parseAmount(String(input.target)) : 0;
  if (target == null || target < 0) throw new ValidationError('Ogiltig besparing');
  const t = today();
  let baseline = 0;
  if (account) baseline = Number((await sql<{ c: number }[]>`SELECT COALESCE(SUM(l.debit - l.credit), 0)::float8 AS c FROM vouchers v JOIN voucher_lines l ON l.voucher_id = v.id WHERE v.company_id = ${actor.companyId} AND l.account_number = ${account} AND v.date BETWEEN ${addDays(t, -364)} AND ${t}`)[0].c);
  const [r] = await sql<{ id: number }[]>`INSERT INTO savings_actions ${sql({ company_id: actor.companyId, title: str(input, 'title', { required: true, label: 'Åtgärd', max: 300 }), account, baseline, target, responsible: str(input, 'responsible', { max: 150 }), start_date: t, created_by: actor.userId })} RETURNING id`;
  await auditBy(sql, actor, 'add', 'savings', r.id);
}

export async function setStatus(actor: Actor, id: number, status: string, input: Record<string, unknown>) {
  if (!['open', 'done', 'dropped'].includes(status)) throw new ValidationError('Ogiltig status');
  const r = await sql`UPDATE savings_actions SET status = ${status}, note = ${str(input, 'note', { max: 1000 })} WHERE id = ${id} AND company_id = ${actor.companyId} RETURNING id`;
  if (!r.length) throw new NotFoundError('Åtgärden');
}
