import 'server-only';
import { sql, type Tx } from '@/lib/db';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors';
import { auditBy } from '@/lib/server/audit';
import { createVoucher } from '@/lib/server/ledger';
import { fromSigned } from '@/lib/ledger-lines';
import { parseAmount } from '@/lib/money';
import { addDays, today } from '@/lib/format';
import type { Actor } from './actor';
import { date, int, optInt, str } from './input';
import { parseKg } from '@/lib/recycling';
import { ACCOUNTS, COSTS, TREATMENT_DAYS, costLines, perHive, saleLines, type CostKind } from '@/lib/apiary';

const NAMES: Record<number, string> = { [ACCOUNTS.honey]: 'Försäljning honung, 12 % moms', [ACCOUNTS.candles]: 'Försäljning bivaxljus, 25 % moms', [ACCOUNTS.pollination]: 'Pollineringstjänster, 25 % moms',
  [ACCOUNTS.colonies]: 'Inköp bisamhällen och drottningar', [ACCOUNTS.upkeep]: 'Foder, behandling och material, biodling', [ACCOUNTS.vat12]: 'Utgående moms 12 %', [ACCOUNTS.vat25]: 'Utgående moms 25 %', [ACCOUNTS.inVat]: 'Ingående moms' };
const ensure = async (tx: Tx, companyId: number, lines: { account: number }[]) => { for (const l of lines) if (NAMES[l.account]) await tx`INSERT INTO accounts (company_id, number, name) VALUES (${companyId}, ${l.account}, ${NAMES[l.account]}) ON CONFLICT DO NOTHING`; };
const bankOf = (input: Record<string, unknown>) => { const b = int(input, 'bank_account', 'Bankkonto'); if (b < 1900 || b > 1999) throw new ValidationError('Välj ett bankkonto (19xx)'); return b; };
const amt = (input: Record<string, unknown>, k: string, label: string, required = true) => { const s = str(input, k); if (!s) { if (required) throw new ValidationError(`Ange ${label}`); return 0; } const a = parseAmount(s); if (a == null || a < 0 || (required && a === 0)) throw new ValidationError(`Ogiltigt belopp: ${label}`); return a; };
const past = (input: Record<string, unknown>, k: string, label: string) => { const d = date(input, k, label); if (d > today()) throw new ValidationError('Datum framåt i tiden'); return d; };
const hiveOf = async (db: Tx | typeof sql, companyId: number, id: number) => { const [h] = await db<{ id: number; name: string }[]>`SELECT id, name FROM bee_hives WHERE id = ${id} AND company_id = ${companyId}`; if (!h) throw new NotFoundError('Samhället'); return h; };

export async function overview(companyId: number) {
  const t = today(), year = t.slice(0, 4);
  const [hives, shared, sales] = await Promise.all([
    sql<{ id: number; name: string; cost: number; kg: number; treated: string | null }[]>`SELECT h.id, h.name,
      (SELECT coalesce(sum(net),0)::float8 FROM bee_costs WHERE hive_id = h.id AND to_char(day,'YYYY') = ${year}) AS cost,
      (SELECT coalesce(sum(kg),0)::float8 FROM bee_harvests WHERE hive_id = h.id AND to_char(day,'YYYY') = ${year}) AS kg,
      (SELECT to_char(max(day),'YYYY-MM-DD') FROM bee_costs WHERE hive_id = h.id AND kind = 'treatment') AS treated
      FROM bee_hives h WHERE h.company_id = ${companyId} ORDER BY h.name`,
    sql<{ s: number }[]>`SELECT coalesce(sum(net),0)::float8 AS s FROM bee_costs WHERE company_id = ${companyId} AND hive_id IS NULL AND to_char(day,'YYYY') = ${year}`,
    sql<{ id: number; day: string; customer: string | null; honey: number; candles: number; pollination: number }[]>`SELECT id, to_char(day,'YYYY-MM-DD') AS day, customer, honey::float8 AS honey, candles::float8 AS candles, pollination::float8 AS pollination
      FROM bee_sales WHERE company_id = ${companyId} ORDER BY day DESC, id DESC LIMIT 50`,
  ]);
  const limit = addDays(t, -TREATMENT_DAYS);
  return { year, shared: shared[0].s, hives: perHive(hives, shared[0].s).map((h) => ({ ...h, untreated: !h.treated || h.treated < limit })), sales };
}

export async function addHive(actor: Actor, input: Record<string, unknown>) {
  const name = str(input, 'name', { required: true, label: 'Samhälle', max: 100 });
  const r = await sql<{ id: number }[]>`INSERT INTO bee_hives (company_id, name) VALUES (${actor.companyId}, ${name}) ON CONFLICT (company_id, name) DO NOTHING RETURNING id`;
  if (!r.length) throw new ConflictError('Samhället finns redan');
  await auditBy(sql, actor, 'create', 'bee_hive', r[0].id, { name });
  return name;
}

export async function harvest(actor: Actor, input: Record<string, unknown>) {
  const hiveId = int(input, 'hive_id', 'Samhälle'); const kg = parseKg(str(input, 'kg')); if (kg == null || kg > 1000) throw new ValidationError('Ange skörden i kilo');
  const d = past(input, 'day', 'Datum');
  const h = await hiveOf(sql, actor.companyId, hiveId);
  const [r] = await sql<{ id: number }[]>`INSERT INTO bee_harvests (company_id, hive_id, day, kg) VALUES (${actor.companyId}, ${hiveId}, ${d}, ${kg}) RETURNING id`;
  await auditBy(sql, actor, 'harvest', 'bee_hive', hiveId, { kg, id: r.id });
  return { name: h.name, kg };
}

/** Kostnad för ett samhälle eller gemensam (utan samhälle) */
export async function cost(actor: Actor, input: Record<string, unknown>) {
  const hiveId = optInt(input, 'hive_id', 'Samhälle'); const kind = str(input, 'kind') as CostKind; if (!(kind in COSTS)) throw new ValidationError('Välj typ av kostnad');
  if (kind === 'treatment' && !hiveId) throw new ValidationError('Varroabehandling registreras per samhälle');
  const gross = amt(input, 'gross', 'beloppet inklusive moms'); const d = past(input, 'day', 'Datum'); const bank = bankOf(input);
  return sql.begin(async (tx) => {
    const h = hiveId ? await hiveOf(tx, actor.companyId, hiveId) : null;
    const r = costLines(kind, gross, bank);
    const [ins] = await tx<{ id: number }[]>`INSERT INTO bee_costs (company_id, hive_id, kind, gross, net, day) VALUES (${actor.companyId}, ${h?.id ?? null}, ${kind}, ${gross}, ${r.net}, ${d}) RETURNING id`;
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `${COSTS[kind][0]}${h ? ` – ${h.name}` : ' – gemensamt'}`, lines: fromSigned(r.lines), sourceType: 'bee_cost', sourceId: ins.id });
    await tx`UPDATE bee_costs SET voucher_id = ${v.id} WHERE id = ${ins.id}`;
    await auditBy(tx, actor, 'cost', 'bee_cost', ins.id, { kind, gross });
    return r;
  });
}

export async function sale(actor: Actor, input: Record<string, unknown>) {
  const honey = amt(input, 'honey', 'honung', false), candles = amt(input, 'candles', 'ljus', false), pollination = amt(input, 'pollination', 'pollinering', false);
  if (honey + candles + pollination === 0) throw new ValidationError('Ange minst ett belopp');
  const customer = str(input, 'customer', { max: 200 }) || null;
  if (pollination && !customer) throw new ValidationError('Ange lantbrukaren som köper pollineringen');
  const d = past(input, 'day', 'Datum'); const bank = bankOf(input);
  return sql.begin(async (tx) => {
    const r = saleLines({ honey, candles, pollination, bank });
    const [ins] = await tx<{ id: number }[]>`INSERT INTO bee_sales (company_id, day, honey, candles, pollination, customer) VALUES (${actor.companyId}, ${d}, ${honey}, ${candles}, ${pollination}, ${customer}) RETURNING id`;
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `Försäljning biodling${customer ? `: ${customer}` : ''}`, lines: fromSigned(r.lines), sourceType: 'bee_sale', sourceId: ins.id });
    await tx`UPDATE bee_sales SET voucher_id = ${v.id} WHERE id = ${ins.id}`;
    await auditBy(tx, actor, 'sale', 'bee_sale', ins.id, { total: r.total });
    return r;
  });
}

/** Att göra: samhällen utan varroabehandling det senaste året */
export async function todoCount(companyId: number) {
  const [r] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM bee_hives h WHERE h.company_id = ${companyId}
    AND NOT EXISTS (SELECT 1 FROM bee_costs c WHERE c.hive_id = h.id AND c.kind = 'treatment' AND c.day >= ${addDays(today(), -TREATMENT_DAYS)})`;
  return r.n;
}
