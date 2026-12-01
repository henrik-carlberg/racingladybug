import 'server-only';
import { sql } from '@/lib/db';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors';
import { auditBy } from '@/lib/server/audit';
import { mailConfigured, sendMail } from '@/lib/server/mail';
import { today } from '@/lib/format';
import { effect, notice, raise } from '@/lib/price-increase';
import { hasPermission } from '@/lib/permissions';
import { isModuleEnabled } from '@/lib/modules/enabled';
import type { Actor } from './actor';
import { str } from './input';

const has = async (t: string) => (await sql<{ ok: boolean }[]>`SELECT to_regclass(${t}) IS NOT NULL AS ok`)[0].ok;
type Plan = { id: number; pct: number; round_kr: boolean; effective_date: string; products: boolean; agreements: boolean; contracts: boolean; message: string; status: string; changed: number; notified: number; applied_at: string | null };
const COLS = sql`id, pct::float8 AS pct, round_kr, to_char(effective_date,'YYYY-MM-DD') AS effective_date, products, agreements, contracts, message, status, changed, notified, to_char(applied_at,'YYYY-MM-DD') AS applied_at`;

/** Vad som berörs och effekten på tolv månaders omsättning för en höjning */
export async function preview(companyId: number, pct: number, roundKr: boolean) {
  const out = { products: [] as { id: number; name: string; price: number; next: number; volume12: number }[], agreements: 0, contracts: [] as { id: number; name: string; customer: string; yearly: number; next: number }[], productEffect: 0, contractEffect: 0 };
  if (await has('inv_products')) {
    const rows = await sql<{ id: number; name: string; price: number; volume12: number }[]>`SELECT p.id, p.sku || ' ' || p.name AS name, p.sales_price::float8 AS price,
      COALESCE((SELECT SUM(l.qty) FROM inv_sales_order_lines l JOIN inv_sales_orders o ON o.id = l.order_id WHERE l.product_id = p.id AND o.company_id = p.company_id AND o.order_date > ${today()}::date - 365), 0)::float8 AS volume12
      FROM inv_products p WHERE p.company_id = ${companyId} AND p.active AND p.sales_price > 0 ORDER BY p.sku`;
    out.products = rows.map((r) => ({ ...r, next: raise(r.price, pct, roundKr) }));
    out.productEffect = effect(rows, pct, roundKr);
  }
  out.agreements = (await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM price_agreements WHERE company_id = ${companyId} AND net_price IS NOT NULL AND (valid_to IS NULL OR valid_to >= ${today()})`)[0].n;
  if (await has('avt_lines')) {
    const rows = await sql<{ id: number; name: string; customer: string; per: number; interval: number }[]>`SELECT a.id, a.name, c.name AS customer, SUM(l.quantity * l.unit_price)::float8 AS per, a.interval_months AS interval
      FROM avt_contracts a JOIN avt_lines l ON l.contract_id = a.id JOIN customers c ON c.id = a.customer_id WHERE a.company_id = ${companyId} AND a.status = 'active' GROUP BY a.id, a.name, c.name, a.interval_months ORDER BY c.name`;
    out.contracts = rows.map((r) => { const yearly = Math.round(r.per * 12 / r.interval); return { id: r.id, name: r.name, customer: r.customer, yearly, next: Math.round(yearly * (1 + pct / 100)) }; });
    out.contractEffect = out.contracts.reduce((a, c) => a + c.next - c.yearly, 0);
  }
  return out;
}

export async function overview(companyId: number, pct: number, roundKr: boolean) {
  const plans = await sql<Plan[]>`SELECT ${COLS} FROM price_increases WHERE company_id = ${companyId} ORDER BY id DESC LIMIT 20`;
  return { plans, preview: await preview(companyId, pct, roundKr), mail: mailConfigured() };
}

export async function create(actor: Actor, input: Record<string, unknown>) {
  const pct = Number(String(input.pct ?? '').replace(',', '.'));
  if (!Number.isFinite(pct) || pct === 0 || pct <= -50 || pct > 100) throw new ValidationError('Ange höjningen i procent');
  const d = String(input.effective_date ?? '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) throw new ValidationError('Ange från vilket datum');
  const row = { company_id: actor.companyId, pct, round_kr: input.round_kr === 'on', effective_date: d, products: input.products === 'on', agreements: input.agreements === 'on', contracts: input.contracts === 'on', message: str(input, 'message', { max: 2000 }), created_by: actor.userId };
  if (!row.products && !row.agreements && !row.contracts) throw new ValidationError('Välj vad som ska höjas');
  const [r] = await sql<{ id: number }[]>`INSERT INTO price_increases ${sql(row)} RETURNING id`;
  await auditBy(sql, actor, 'create', 'price_increase', r.id, { pct, d });
  return r.id;
}

/** Genomför höjningen: nya priser på valda artiklar, kundprisavtal (nettopriser) och avtalsrader */
export async function apply(actor: Actor, id: number) {
  return sql.begin(async (tx) => {
    const [p] = await tx<Plan[]>`SELECT ${COLS} FROM price_increases WHERE id = ${id} AND company_id = ${actor.companyId} FOR UPDATE`;
    if (!p) throw new NotFoundError('Prishöjningen');
    if (p.status !== 'planned') throw new ConflictError('Prishöjningen är redan genomförd eller avbruten');
    if (p.effective_date > today()) throw new ConflictError(`Prishöjningen gäller från ${p.effective_date}`);
    const f = 1 + p.pct / 100, rk = p.round_kr;
    const rnd = (col: ReturnType<typeof sql>) => (rk ? sql`round(${col} * ${f}::numeric / 100) * 100` : sql`round(${col} * ${f}::numeric)`);
    let n = 0;
    // Artikelpriser ändras annars bara med inköpsbehörighet i lagermodulen – samma krav här
    let productsOk = false;
    if (p.products && (await has('inv_products'))) {
      const [m] = await tx<{ role: string; permissions: string[] | null }[]>`SELECT role, permissions FROM memberships WHERE company_id = ${actor.companyId} AND user_id = ${actor.userId}`;
      if (!m || !hasPermission(m.role, m.permissions, 'purchasing')) throw new ConflictError('Höjning av artikelpriser kräver behörighet för inköp – avmarkera artiklar eller be någon med den behörigheten');
      if (!(await isModuleEnabled(actor.companyId, 'lager'))) throw new ConflictError('Lagermodulen är inte aktiverad – avmarkera artiklar');
      productsOk = true;
    }
    if (productsOk) n += (await tx`UPDATE inv_products SET sales_price = ${rnd(sql`sales_price`)} WHERE company_id = ${actor.companyId} AND active AND sales_price > 0`).count;
    if (p.agreements) n += (await tx`UPDATE price_agreements SET net_price = ${rnd(sql`net_price`)} WHERE company_id = ${actor.companyId} AND net_price IS NOT NULL AND (valid_to IS NULL OR valid_to >= ${today()})`).count;
    if (p.contracts && (await has('avt_lines'))) n += (await tx`UPDATE avt_lines l SET unit_price = ${rnd(sql`l.unit_price`)} FROM avt_contracts a WHERE a.id = l.contract_id AND a.company_id = ${actor.companyId} AND a.status = 'active'`).count;
    await tx`UPDATE price_increases SET status = 'applied', applied_at = now(), changed = ${n} WHERE id = ${id}`;
    await auditBy(tx, actor, 'apply', 'price_increase', id, { changed: n });
    return n;
  });
}

export async function cancel(actor: Actor, id: number) {
  const r = await sql`UPDATE price_increases SET status = 'cancelled' WHERE id = ${id} AND company_id = ${actor.companyId} AND status = 'planned' RETURNING id`;
  if (!r.length) throw new NotFoundError('Planerad prishöjning');
}

/** Aviserar kunder med e-post som har köpt de senaste tolv månaderna eller har avtal eller prisavtal */
export async function notify(actor: Actor, id: number) {
  const [p] = await sql<Plan[]>`SELECT ${COLS} FROM price_increases WHERE id = ${id} AND company_id = ${actor.companyId}`;
  if (!p) throw new NotFoundError('Prishöjningen');
  if (p.status === 'cancelled') throw new ConflictError('Prishöjningen är avbruten');
  if (!mailConfigured()) throw new ConflictError('E-post är inte konfigurerad');
  const [co] = await sql<{ name: string }[]>`SELECT name FROM companies WHERE id = ${actor.companyId}`;
  const avt = await has('avt_contracts');
  const customers = await sql<{ name: string; email: string }[]>`SELECT DISTINCT c.name, c.email FROM customers c WHERE c.company_id = ${actor.companyId} AND c.email <> '' AND (
    EXISTS (SELECT 1 FROM invoices i WHERE i.customer_id = c.id AND i.status <> 'draft' AND i.invoice_date > ${today()}::date - 365)
    OR EXISTS (SELECT 1 FROM price_agreements a WHERE a.customer_id = c.id)
    ${avt ? sql`OR EXISTS (SELECT 1 FROM avt_contracts a WHERE a.customer_id = c.id AND a.status = 'active')` : sql``})`;
  let sent = 0;
  for (const c of customers) if (await sendMail(c.email, `Prisjustering från ${p.effective_date}`, notice({ company: co.name, customer: c.name, pct: p.pct, date: p.effective_date, message: p.message }))) sent++;
  await sql`UPDATE price_increases SET notified = notified + ${sent} WHERE id = ${id}`;
  await auditBy(sql, actor, 'notify', 'price_increase', id, { sent });
  return sent;
}

/** Dagligt jobb: planerade höjningar som börjat gälla genomförs */
export async function applyDue() {
  let n = 0;
  for (const r of await sql<{ id: number; company_id: number; created_by: number | null }[]>`SELECT id, company_id, created_by FROM price_increases WHERE status = 'planned' AND effective_date <= ${today()}`) {
    // Genomförs i skaparens namn och bara om hen fortfarande har behörighet för fakturering
    const [m] = await sql<{ user_id: number; role: string; permissions: string[] | null }[]>`SELECT user_id, role, permissions FROM memberships WHERE company_id = ${r.company_id} AND user_id = ${r.created_by}`;
    if (!m || !hasPermission(m.role, m.permissions, 'invoicing')) continue;
    await apply({ companyId: r.company_id, userId: m.user_id, apiKeyId: null, role: m.role as Actor['role'] }, r.id).then(() => n++, (e) => console.error('prishöjning', r.id, e instanceof Error ? e.message : e));
  }
  return n;
}
