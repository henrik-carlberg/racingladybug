import 'server-only';
import { sql } from '@/lib/db';
import { NotFoundError, ValidationError } from '@/lib/errors';
import { auditBy } from '@/lib/server/audit';
import { today } from '@/lib/format';
import { forecast, type Asset, type Plan } from '@/lib/depreciation-forecast';
import type { Actor } from './actor';

async function data(companyId: number) {
  const assets = await sql<Asset[]>`SELECT a.id, a.name, a.cost::float8 AS cost, a.residual::float8 AS residual, a.life_months AS "lifeMonths", to_char(a.dep_start,'YYYY-MM-DD') AS "depStart", a.dep_account AS account,
      COALESCE((SELECT SUM(d.amount) FROM asset_depreciations d WHERE d.asset_id = a.id), 0)::float8 AS booked
    FROM assets a WHERE a.company_id = ${companyId} AND a.status = 'active' ORDER BY a.name`;
  const plans = await sql<(Plan & { planned: string | null })[]>`SELECT id, name, investment::float8 AS amount, residual::float8 AS residual, life_years AS "lifeYears", to_char(planned_date,'YYYY-MM-DD') AS planned,
      COALESCE(to_char(planned_date,'YYYY-MM-DD'), to_char(date_trunc('month', ${today()}::date) + interval '1 month','YYYY-MM-DD')) AS start
    FROM investment_calcs WHERE company_id = ${companyId} AND status = 'approved' AND asset_id IS NULL ORDER BY name`;
  return { assets, plans };
}

export async function overview(companyId: number) {
  const t = today(), { assets, plans } = await data(companyId);
  // Prognosen börjar med nästa månad – innevarande och tidigare månader är bokförda eller bokförs i månadsbokslutet
  const from = (() => { const [y, m] = t.split('-').map(Number); return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`; })();
  const f = forecast(assets, plans, from, 5);
  return { from, rows: f.rows, assets: assets.map((a) => ({ ...a, book: a.cost - a.booked })), plans, bookNow: assets.reduce((s, a) => s + a.cost - a.booked, 0) };
}

export async function setPlannedDate(actor: Actor, id: number, input: Record<string, unknown>) {
  const d = String(input.planned_date ?? '');
  if (d && !/^\d{4}-\d{2}-\d{2}$/.test(d)) throw new ValidationError('Ogiltigt datum');
  const r = await sql`UPDATE investment_calcs SET planned_date = ${d || null} WHERE id = ${id} AND company_id = ${actor.companyId} AND status = 'approved' RETURNING id`;
  if (!r.length) throw new NotFoundError('Investeringen');
}

/** Prognosen skrivs in i resultatbudgeten per månad och avskrivningskonto (ersätter dessa konton för månaderna) */
export async function toBudget(actor: Actor) {
  const { assets, plans } = await data(actor.companyId);
  const o = await overview(actor.companyId);
  const f = forecast(assets, plans, o.from, 5);
  let n = 0;
  await sql.begin(async (tx) => {
    for (const [m, accounts] of f.byMonth) for (const [account, amount] of accounts) {
      if (account < 3000 || account > 8999) continue;
      await tx`INSERT INTO account_budgets (company_id, year, month, account, amount) VALUES (${actor.companyId}, ${Number(m.slice(0, 4))}, ${Number(m.slice(5, 7))}, ${account}, ${amount})
        ON CONFLICT (company_id, year, month, account) DO UPDATE SET amount = EXCLUDED.amount`;
      n++;
    }
    await auditBy(tx, actor, 'to_budget', 'depreciation_forecast', 0, { rows: n });
  });
  return n;
}
