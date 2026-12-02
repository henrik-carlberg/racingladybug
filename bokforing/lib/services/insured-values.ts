import 'server-only';
import { sql } from '@/lib/db';
import { NotFoundError, ValidationError } from '@/lib/errors';
import { addDays, today } from '@/lib/format';
import { parseAmount } from '@/lib/money';
import { ASSET_COVERS, COVERS, bookValue, insuranceGaps, type Covers } from '@/lib/insured-values';
import type { Actor } from './actor';

export async function overview(companyId: number) {
  const t = today();
  const assets = await sql<{ category: string; cost: number; residual: number; life: number; dep_start: string }[]>`SELECT category, cost::float8 AS cost, COALESCE(residual, 0)::float8 AS residual, life_months AS life,
    to_char(COALESCE(dep_start, acquired_on),'YYYY-MM-DD') AS dep_start FROM assets WHERE company_id = ${companyId} AND status = 'active'`;
  const [it] = await sql<{ cost: number }[]>`SELECT COALESCE(SUM(cost), 0)::float8 AS cost FROM it_equipment WHERE company_id = ${companyId} AND status IN ('in_use', 'in_stock') AND asset_id IS NULL`;
  const [stock] = await sql<{ value: number }[]>`SELECT COALESCE(SUM(s.qty * COALESCE(NULLIF(p.avg_cost, 0), p.purchase_price)), 0)::float8 AS value FROM inv_stock s JOIN inv_products p ON p.id = s.product_id WHERE p.company_id = ${companyId}`;
  const policies = await sql<{ id: number; insurer: string; kind: string; policy_no: string; insured_amount: number | null; covers: Covers | null; end_date: string | null }[]>`SELECT id, insurer, kind, policy_no,
    insured_amount::float8 AS insured_amount, covers, to_char(end_date,'YYYY-MM-DD') AS end_date FROM insurance_policies WHERE company_id = ${companyId} AND (end_date IS NULL OR end_date >= ${t}) ORDER BY insurer, kind`;
  const sum = (c: Covers) => {
    const list = assets.filter((a) => ASSET_COVERS[a.category] === c);
    const replacement = list.reduce((s, a) => s + a.cost, 0) + (c === 'inventarier' ? it.cost : 0) + (c === 'varulager' ? stock.value : 0);
    const book = list.reduce((s, a) => s + bookValue({ cost: a.cost, residual: a.residual, lifeMonths: a.life, depStart: a.dep_start }, t), 0) + (c === 'inventarier' ? it.cost : 0) + (c === 'varulager' ? stock.value : 0);
    const ps = policies.filter((p) => p.covers === c);
    return { covers: c, replacement: Math.round(replacement), book: Math.round(book), insured: ps.length ? ps.reduce((s, p) => s + (p.insured_amount ?? 0), 0) : null };
  };
  const rows = insuranceGaps((Object.keys(COVERS) as Covers[]).map(sum)).filter((r) => r.replacement > 0 || r.insured != null);
  const renewals = policies.filter((p) => p.end_date && p.end_date <= addDays(t, 60));
  return { rows, policies, renewals, warnings: rows.filter((r) => r.missing || r.under).length + renewals.length };
}

export async function setInsured(actor: Actor, policyId: number, input: Record<string, unknown>) {
  const covers = String(input.covers ?? '');
  if (covers && !(covers in COVERS)) throw new ValidationError('Välj vad försäkringen avser');
  const raw = String(input.insured_amount ?? '').trim();
  const amount = raw ? parseAmount(raw) : null;
  if (raw && (amount == null || amount < 0)) throw new ValidationError('Ogiltigt försäkringsbelopp');
  const r = await sql`UPDATE insurance_policies SET insured_amount = ${amount}, covers = ${covers || null} WHERE id = ${policyId} AND company_id = ${actor.companyId} RETURNING id`;
  if (!r.length) throw new NotFoundError('Försäkringen');
}
