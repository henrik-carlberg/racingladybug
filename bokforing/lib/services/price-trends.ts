import 'server-only';
import { sql } from '@/lib/db';
import { NotFoundError, ValidationError } from '@/lib/errors';
import { auditBy } from '@/lib/server/audit';
import { today } from '@/lib/format';
import { priceTrends, type CostLine } from '@/lib/price-trends';
import type { Actor } from './actor';

export async function inflation(companyId: number) {
  const [s] = await sql<{ inflation_pct: number }[]>`SELECT inflation_pct::float8 AS inflation_pct FROM price_trend_settings WHERE company_id = ${companyId}`;
  return s?.inflation_pct ?? 2;
}

export async function overview(companyId: number) {
  const t = today();
  const infl = await inflation(companyId);
  // Kostnadsrader per leverantörsfaktura: fördelningen om den finns, annars leverantörens standardkonto med beloppet exklusive moms
  const lines = await sql<CostLine[]>`SELECT i.supplier_id AS supplier, COALESCE((c->>'account')::int, s.default_account) AS account, to_char(i.invoice_date,'YYYY-MM-DD') AS date,
      COALESCE((c->>'amount')::float8, (i.total - i.vat)::float8) AS amount
    FROM supplier_invoices i JOIN suppliers s ON s.id = i.supplier_id AND s.company_id = i.company_id
      LEFT JOIN LATERAL jsonb_array_elements(COALESCE(i.cost_lines, '[]'::jsonb)) c ON true
    WHERE i.company_id = ${companyId} AND i.status <> 'draft' AND i.invoice_date > ${t}::date - 730 AND i.invoice_date <= ${t}`;
  const rows = priceTrends(lines.filter((l) => l.account >= 4000 && l.account <= 8999), t, infl);
  const names = new Map((await sql<{ id: number; name: string }[]>`SELECT id, name FROM suppliers WHERE company_id = ${companyId}`).map((s) => [s.id, s.name]));
  const actions = new Set((await sql<{ supplier_id: number; account: number }[]>`SELECT supplier_id, account FROM savings_actions WHERE company_id = ${companyId} AND status = 'open' AND supplier_id IS NOT NULL`).map((a) => `${a.supplier_id}:${a.account}`));
  const out = rows.map((r) => ({ ...r, name: names.get(r.supplier) ?? '?', hasAction: actions.has(`${r.supplier}:${r.account}`) }));
  return { inflation: infl, rows: out, above: out.filter((r) => r.aboveInflation), extra: out.reduce((s, r) => s + r.extra, 0) };
}

export async function setInflation(actor: Actor, input: Record<string, unknown>) {
  const v = Number(String(input.inflation_pct ?? '').replace(',', '.').replace('%', '').trim());
  if (!Number.isFinite(v) || v < -20 || v > 50) throw new ValidationError('Ange inflationen i procent (KPI-förändring senaste året)');
  await sql`INSERT INTO price_trend_settings (company_id, inflation_pct) VALUES (${actor.companyId}, ${v}) ON CONFLICT (company_id) DO UPDATE SET inflation_pct = EXCLUDED.inflation_pct`;
}

/** Leverantören blir en omförhandlingsåtgärd i besparingsprogrammet med den extra årskostnaden som mål */
export async function renegotiate(actor: Actor, input: Record<string, unknown>) {
  const supplier = Number(input.supplier), account = Number(input.account);
  const o = await overview(actor.companyId);
  const r = o.rows.find((x) => x.supplier === supplier && x.account === account);
  if (!r) throw new NotFoundError('Leverantören');
  if (r.hasAction) throw new ValidationError('Det finns redan en öppen åtgärd för leverantören');
  const t = today();
  const [{ baseline }] = await sql<{ baseline: number }[]>`SELECT COALESCE(SUM(l.debit - l.credit), 0)::float8 AS baseline FROM vouchers v JOIN voucher_lines l ON l.voucher_id = v.id
    WHERE v.company_id = ${actor.companyId} AND l.account_number = ${account} AND v.date > ${t}::date - 365 AND v.date <= ${t}`;
  const [a] = await sql<{ id: number }[]>`INSERT INTO savings_actions ${sql({ company_id: actor.companyId, title: `Omförhandla priset med ${r.name} (+${r.change.toLocaleString('sv-SE')} % mot ${o.inflation.toLocaleString('sv-SE')} % inflation)`,
    account, baseline, target: r.extra, responsible: '', start_date: t, created_by: actor.userId, supplier_id: supplier })} RETURNING id`;
  await auditBy(sql, actor, 'add', 'savings', a.id);
}
