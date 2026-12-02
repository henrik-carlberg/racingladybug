import 'server-only';
import { sql } from '@/lib/db';
import { ValidationError } from '@/lib/errors';
import { auditBy } from '@/lib/server/audit';
import { parseAmount } from '@/lib/money';
import { DEFAULT_RULES, lineFlags, type ClaimLine, type Policy, type PolicyRule } from '@/lib/travel-policy';
import type { Actor } from './actor';

export async function policy(companyId: number): Promise<Policy & { saved: boolean }> {
  const [p] = await sql<{ rules: PolicyRule[]; forbidden_words: string[]; receipt_over: number | null }[]>`SELECT rules, forbidden_words, receipt_over::float8 AS receipt_over FROM travel_policies WHERE company_id = ${companyId}`;
  return p ? { rules: p.rules, forbiddenWords: p.forbidden_words, receiptOver: p.receipt_over, saved: true } : { rules: DEFAULT_RULES, forbiddenWords: ['alkohol', 'vin', 'öl', 'sprit'], receiptOver: 0, saved: false };
}

/** Avvikelser per rad i en räkning (bara bolagets egna räkningar) */
export async function flagsForClaim(companyId: number, claimId: number) {
  const p = await policy(companyId);
  const lines = await sql<ClaimLine[]>`SELECT l.id, l.kind, l.account, l.amount::float8 AS amount, COALESCE(l.description, '') AS description, (l.attachment_id IS NOT NULL) AS "hasReceipt", l.nights
    FROM exp_lines l JOIN exp_claims c ON c.id = l.claim_id WHERE c.id = ${claimId} AND c.company_id = ${companyId} ORDER BY l.id`;
  return lines.map((l) => ({ id: l.id, description: l.description, amount: l.amount, flags: lineFlags(l, p) })).filter((l) => l.flags.length);
}

/** Avvikelser per anställd och månad (inskickade räkningar senaste sex månaderna) */
export async function summary(companyId: number) {
  const p = await policy(companyId);
  const lines = await sql<(ClaimLine & { employee: string; month: string; claim_id: number })[]>`SELECT l.id, l.kind, l.account, l.amount::float8 AS amount, COALESCE(l.description, '') AS description,
      (l.attachment_id IS NOT NULL) AS "hasReceipt", l.nights, e.first_name || ' ' || e.last_name AS employee, to_char(COALESCE(c.submitted_at, c.created_at),'YYYY-MM') AS month, c.id AS claim_id
    FROM exp_lines l JOIN exp_claims c ON c.id = l.claim_id JOIN employees e ON e.id = c.employee_id
    WHERE c.company_id = ${companyId} AND c.status <> 'draft' AND COALESCE(c.submitted_at, c.created_at) > now() - interval '6 months'`;
  const per = new Map<string, { employee: string; month: string; deviations: number; amount: number }>();
  for (const l of lines) {
    const f = lineFlags(l, p); if (!f.length) continue;
    const k = `${l.employee}|${l.month}`;
    const x = per.get(k) ?? { employee: l.employee, month: l.month, deviations: 0, amount: 0 };
    x.deviations += f.length; x.amount += l.amount; per.set(k, x);
  }
  return { policy: p, rows: [...per.values()].sort((a, b) => b.month.localeCompare(a.month) || a.employee.localeCompare(b.employee)) };
}

export async function save(actor: Actor, input: Record<string, unknown>) {
  const rules: PolicyRule[] = [];
  for (let i = 1; i <= 6; i++) {
    const acc = String(input[`account_${i}`] ?? '').trim(); if (!acc) continue;
    const account = Number(acc), max = parseAmount(String(input[`max_${i}`] ?? ''));
    if (!Number.isInteger(account) || account < 4000 || account > 7999) throw new ValidationError(`Ogiltigt konto på rad ${i}`);
    if (max == null || max <= 0) throw new ValidationError(`Ange beloppsgräns på rad ${i}`);
    rules.push({ account, max, label: String(input[`label_${i}`] ?? '').trim().slice(0, 100) || `Konto ${account}` });
  }
  const words = String(input.forbidden_words ?? '').split(',').map((w) => w.trim().toLowerCase()).filter(Boolean).slice(0, 30).map((w) => w.slice(0, 40));
  const raw = String(input.receipt_over ?? '').trim();
  const receiptOver = raw ? parseAmount(raw) : null;
  if (raw && (receiptOver == null || receiptOver < 0)) throw new ValidationError('Ogiltigt belopp för kvittokrav');
  await sql`INSERT INTO travel_policies (company_id, rules, forbidden_words, receipt_over) VALUES (${actor.companyId}, ${sql.json(rules as never)}, ${words}, ${receiptOver})
    ON CONFLICT (company_id) DO UPDATE SET rules = EXCLUDED.rules, forbidden_words = EXCLUDED.forbidden_words, receipt_over = EXCLUDED.receipt_over`;
  await auditBy(sql, actor, 'save', 'travel_policy', 0);
}
