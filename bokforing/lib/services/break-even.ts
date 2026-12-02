import 'server-only';
import { sql } from '@/lib/db';
import { ValidationError } from '@/lib/errors';
import { today } from '@/lib/format';
import { breakEven, isVariableByDefault, whatIf } from '@/lib/break-even';
import type { Actor } from './actor';

export async function overview(companyId: number, w: { pricePct: number; volumePct: number; fixedChange: number }) {
  const t = today();
  const sums = await sql<{ account: number; name: string | null; amount: number }[]>`SELECT l.account_number AS account, (SELECT name FROM accounts a WHERE a.company_id = ${companyId} AND a.number = l.account_number) AS name,
      SUM(l.debit - l.credit)::float8 AS amount FROM voucher_lines l JOIN vouchers v ON v.id = l.voucher_id
    WHERE v.company_id = ${companyId} AND v.date > ${t}::date - 365 AND v.date <= ${t} AND l.account_number BETWEEN 3000 AND 7999 GROUP BY 1 ORDER BY 1`;
  const marks = new Map((await sql<{ account: number; kind: 'variable' | 'fixed' }[]>`SELECT account, kind FROM break_even_accounts WHERE company_id = ${companyId}`).map((m) => [m.account, m.kind]));
  const kindOf = (a: number) => marks.get(a) ?? (isVariableByDefault(a) ? 'variable' : 'fixed');
  const costs = sums.filter((s) => s.account >= 4000).map((s) => ({ ...s, kind: kindOf(s.account), marked: marks.has(s.account) }));
  const sales = -sums.filter((s) => s.account < 4000).reduce((a, s) => a + s.amount, 0);
  const base = { sales: Math.round(sales), variable: Math.round(costs.filter((c) => c.kind === 'variable').reduce((a, c) => a + c.amount, 0)), fixed: Math.round(costs.filter((c) => c.kind === 'fixed').reduce((a, c) => a + c.amount, 0)) };
  const changed = w.pricePct !== 0 || w.volumePct !== 0 || w.fixedChange !== 0;
  return { base: breakEven(base), scenario: changed ? whatIf(base, w) : null, costs: costs.sort((a, b) => b.amount - a.amount) };
}

export async function markAccount(actor: Actor, input: Record<string, unknown>) {
  const account = Number(input.account), kind = String(input.kind ?? '');
  if (!Number.isInteger(account) || account < 4000 || account > 7999) throw new ValidationError('Ogiltigt konto');
  if (kind === 'default') { await sql`DELETE FROM break_even_accounts WHERE company_id = ${actor.companyId} AND account = ${account}`; return; }
  if (kind !== 'variable' && kind !== 'fixed') throw new ValidationError('Välj rörlig eller fast');
  await sql`INSERT INTO break_even_accounts (company_id, account, kind) VALUES (${actor.companyId}, ${account}, ${kind}) ON CONFLICT (company_id, account) DO UPDATE SET kind = EXCLUDED.kind`;
}
