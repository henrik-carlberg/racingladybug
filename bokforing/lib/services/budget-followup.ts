import 'server-only';
import { sql } from '@/lib/db';
import { ValidationError } from '@/lib/errors';
import { auditBy } from '@/lib/server/audit';
import { parseAmount } from '@/lib/money';
import { flagged, variance } from '@/lib/budget-followup';
import { budgetGrid } from './budget';
import type { Actor } from './actor';
import { str } from './input';

export async function settings(companyId: number) {
  const [s] = await sql<{ threshold_pct: number; threshold_amount: number }[]>`SELECT threshold_pct::float8 AS threshold_pct, threshold_amount::float8 AS threshold_amount FROM budget_followup_settings WHERE company_id = ${companyId}`;
  return s ?? { threshold_pct: 10, threshold_amount: 1000000 };
}

export async function followup(companyId: number, year: number, month: number) {
  const s = await settings(companyId);
  const g = await budgetGrid(companyId, year);
  const notes = await sql<{ account: number; explanation: string; action: string; responsible_id: number | null; responsible: string | null }[]>`SELECT n.account, n.explanation, n.action, n.responsible_id, u.name AS responsible
    FROM budget_variance_notes n LEFT JOIN users u ON u.id = n.responsible_id WHERE n.company_id = ${companyId} AND n.year = ${year} AND n.month = ${month}`;
  const rows = g.accounts.map((a) => {
    const b = g.budget.get(`${a.account}:${month}`) ?? 0, act = g.actual.get(`${a.account}:${month}`) ?? 0;
    let yb = 0, ya = 0;
    for (let m = 1; m <= month; m++) { yb += g.budget.get(`${a.account}:${m}`) ?? 0; ya += g.actual.get(`${a.account}:${m}`) ?? 0; }
    const v = variance(a.account, act, b), yv = variance(a.account, ya, yb);
    const note = notes.find((n) => n.account === a.account) ?? null;
    return { ...a, budget: b, actual: act, ...v, ytdBudget: yb, ytdActual: ya, ytdDiff: yv.diff, flagged: flagged(a.account, act, b, s.threshold_pct, s.threshold_amount), note };
  }).filter((r) => r.budget || r.actual);
  const flaggedRows = rows.filter((r) => r.flagged);
  const sum = (f: (r: (typeof rows)[number]) => number, inc: boolean) => rows.filter((r) => (r.account < 4000) === inc).reduce((a, r) => a + f(r), 0);
  const members = await sql<{ id: number; name: string }[]>`SELECT u.id, u.name FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.company_id = ${companyId} AND m.role IN ('owner', 'accountant') ORDER BY u.name`;
  return { settings: s, rows, flagged: flaggedRows, missing: flaggedRows.filter((r) => !r.note).length, hasBudget: g.budget.size > 0, members,
    totals: { revenue: sum((r) => r.actual, true), budgetRevenue: sum((r) => r.budget, true), costs: sum((r) => r.actual, false), budgetCosts: sum((r) => r.budget, false) } };
}

export async function saveNote(actor: Actor, input: Record<string, unknown>) {
  const year = Number(input.year), month = Number(input.month), account = Number(input.account);
  if (!Number.isInteger(year) || year < 2000 || year > 2100 || !Number.isInteger(month) || month < 1 || month > 12 || !Number.isInteger(account) || account < 3000 || account > 8999) throw new ValidationError('Ogiltig period eller konto');
  let responsible: number | null = null;
  if (String(input.responsible_id ?? '')) {
    const [m] = await sql<{ user_id: number }[]>`SELECT user_id FROM memberships WHERE company_id = ${actor.companyId} AND user_id = ${Number(input.responsible_id) || 0}`;
    if (!m) throw new ValidationError('Den ansvariga har inte tillgång till bolaget');
    responsible = m.user_id;
  }
  const row = { company_id: actor.companyId, year, month, account, explanation: str(input, 'explanation', { required: true, label: 'Förklaring', max: 1000 }), action: str(input, 'action', { max: 1000 }), responsible_id: responsible, updated_by: actor.userId };
  await sql`INSERT INTO budget_variance_notes ${sql(row)} ON CONFLICT (company_id, year, month, account) DO UPDATE SET explanation = EXCLUDED.explanation, action = EXCLUDED.action, responsible_id = EXCLUDED.responsible_id, updated_by = EXCLUDED.updated_by, updated_at = now()`;
  await auditBy(sql, actor, 'note', 'budget_variance', 0, { year, month, account });
}

export async function saveSettings(actor: Actor, input: Record<string, unknown>) {
  const pct = Number(String(input.threshold_pct ?? '').replace(',', '.')), amount = parseAmount(String(input.threshold_amount ?? '').trim());
  if (!Number.isFinite(pct) || pct < 0 || pct > 1000 || amount == null || amount < 0) throw new ValidationError('Ogiltig tröskel');
  await sql`INSERT INTO budget_followup_settings (company_id, threshold_pct, threshold_amount) VALUES (${actor.companyId}, ${pct}, ${amount}) ON CONFLICT (company_id) DO UPDATE SET threshold_pct = EXCLUDED.threshold_pct, threshold_amount = EXCLUDED.threshold_amount`;
}

/** Förklarade avvikelser för månaderna i en period – till styrelsepaketet */
export async function notesForPeriod(companyId: number, from: string, to: string) {
  return sql<{ year: number; month: number; account: number; name: string | null; explanation: string; action: string }[]>`SELECT n.year, n.month, n.account, a.name, n.explanation, n.action FROM budget_variance_notes n
    LEFT JOIN accounts a ON a.company_id = n.company_id AND a.number = n.account
    WHERE n.company_id = ${companyId} AND make_date(n.year, n.month, 1) BETWEEN date_trunc('month', ${from}::date) AND ${to}::date ORDER BY n.year, n.month, n.account`;
}
