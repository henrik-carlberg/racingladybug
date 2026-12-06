import 'server-only';
import { sql, type Tx } from '@/lib/db';
import { ConflictError, ValidationError } from '@/lib/errors';
import { auditBy } from '@/lib/server/audit';
import { createVoucher } from '@/lib/server/ledger';
import { fromSigned } from '@/lib/ledger-lines';
import { parseAmount } from '@/lib/money';
import { monthEnd, today } from '@/lib/format';
import { date, int, str } from './input';
import type { Actor } from './actor';
import { ACCOUNTS, WASTE_WARN_PCT, dayLines, incomingLines, outgoingLines, settleLines, vatIn, wasteLines, wasteShare } from '@/lib/florist';

const NAMES: Record<number, string> = { [ACCOUNTS.store]: 'Försäljning blommor och växter, 25 % moms', [ACCOUNTS.arrangement]: 'Binderier begravning och bröllop, 25 % moms', [ACCOUNTS.commission]: 'Provision förmedlade blomsterordrar',
  [ACCOUNTS.networkSale]: 'Levererade nätverksordrar, 25 % moms', [ACCOUNTS.vat]: 'Utgående moms 25 %', [ACCOUNTS.networkDebt]: 'Skuld till blomsternätverk', [ACCOUNTS.networkReceivable]: 'Fordran på blomsternätverk',
  [ACCOUNTS.waste]: 'Svinn blommor', [ACCOUNTS.stock]: 'Lager av handelsvaror', [ACCOUNTS.fee]: 'Avgifter blomsternätverk' };
const ensure = async (tx: Tx, companyId: number, lines: { account: number }[]) => { for (const l of lines) if (NAMES[l.account]) await tx`INSERT INTO accounts (company_id, number, name) VALUES (${companyId}, ${l.account}, ${NAMES[l.account]}) ON CONFLICT DO NOTHING`; };
const bankOf = (input: Record<string, unknown>) => { const b = int(input, 'bank_account', 'Bankkonto'); if (b < 1900 || b > 1999) throw new ValidationError('Välj ett bankkonto (19xx)'); return b; };
const amt = (input: Record<string, unknown>, k: string, label: string, required = true) => { const s = str(input, k); if (!s) { if (required) throw new ValidationError(`Ange ${label}`); return 0; } const a = parseAmount(s); if (a == null || a < 0 || (required && a === 0)) throw new ValidationError(`Ogiltigt belopp: ${label}`); return a; };
const past = (input: Record<string, unknown>, k: string, label: string) => { const d = date(input, k, label); if (d > today()) throw new ValidationError('Datum framåt i tiden'); return d; };
const isPeriod = (p: string) => /^\d{4}-(0[1-9]|1[0-2])$/.test(p);
const prevPeriod = (t: string) => { const [y, m] = t.split('-').map(Number); return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`; };

type Day = { id: number; day: string; store: number; arrangement: number };
type NetOrder = { id: number; kind: 'out' | 'in'; ref: string; recipient: string; order_on: string; gross: number; commission: number; settlement_id: number | null };
type Settlement = { id: number; period: string; debt: number; receivable: number; fee: number };

/** Svinn och försäljning exkl. moms för en månad */
async function monthWaste(db: Tx | typeof sql, companyId: number, period: string) {
  const [r] = await db<{ waste: number; sales: number }[]>`SELECT
    (SELECT coalesce(sum(cost),0)::float8 FROM florist_waste WHERE company_id = ${companyId} AND to_char(day,'YYYY-MM') = ${period}) AS waste,
    (SELECT coalesce(sum(store + arrangement),0)::float8 FROM florist_days WHERE company_id = ${companyId} AND to_char(day,'YYYY-MM') = ${period}) AS sales`;
  const salesNet = r.sales - vatIn(r.sales);
  return { waste: r.waste, salesNet, share: wasteShare(r.waste, salesNet) };
}

export async function overview(companyId: number) {
  const t = today(), cur = t.slice(0, 7), prev = prevPeriod(t);
  const [days, orders, settlements, waste, m] = await Promise.all([
    sql<Day[]>`SELECT id, to_char(day,'YYYY-MM-DD') AS day, store::float8 AS store, arrangement::float8 AS arrangement FROM florist_days WHERE company_id = ${companyId} ORDER BY day DESC LIMIT 31`,
    sql<NetOrder[]>`SELECT id, kind, ref, recipient, to_char(order_on,'YYYY-MM-DD') AS order_on, gross::float8 AS gross, commission::float8 AS commission, settlement_id FROM florist_network_orders WHERE company_id = ${companyId} ORDER BY (settlement_id IS NULL) DESC, order_on DESC, id DESC LIMIT 200`,
    sql<Settlement[]>`SELECT id, period, debt::float8 AS debt, receivable::float8 AS receivable, fee::float8 AS fee FROM florist_settlements WHERE company_id = ${companyId} ORDER BY period DESC LIMIT 12`,
    sql<{ id: number; day: string; cost: number; note: string }[]>`SELECT id, to_char(day,'YYYY-MM-DD') AS day, cost::float8 AS cost, note FROM florist_waste WHERE company_id = ${companyId} ORDER BY day DESC, id DESC LIMIT 30`,
    monthWaste(sql, companyId, cur),
  ]);
  const open = orders.filter((o) => !o.settlement_id && o.order_on.slice(0, 7) <= prev);
  return {
    days, orders, settlements, waste, month: { period: cur, ...m, warn: m.share > WASTE_WARN_PCT }, prev,
    toSettle: { debt: open.filter((o) => o.kind === 'out').reduce((s, o) => s + o.gross - o.commission, 0), receivable: open.filter((o) => o.kind === 'in').reduce((s, o) => s + o.gross, 0), count: open.length, settled: settlements.some((s) => s.period === prev) },
  };
}

export async function bookDay(actor: Actor, input: Record<string, unknown>) {
  const d = past(input, 'day', 'Datum'); const store = amt(input, 'store', 'butiksförsäljningen', false); const arrangement = amt(input, 'arrangement', 'binderiförsäljningen', false);
  if (!store && !arrangement) throw new ValidationError('Dagen har inga belopp att bokföra');
  const bank = bankOf(input);
  return sql.begin(async (tx) => {
    const ins = await tx<{ id: number }[]>`INSERT INTO florist_days (company_id, day, store, arrangement) VALUES (${actor.companyId}, ${d}, ${store}, ${arrangement}) ON CONFLICT (company_id, day) DO NOTHING RETURNING id`;
    if (!ins.length) throw new ConflictError('Dagen är redan bokförd');
    const r = dayLines({ store, arrangement, bank });
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `Dagskassa blomsterbutik ${d}`, lines: fromSigned(r.lines), sourceType: 'florist_day', sourceId: ins[0].id });
    await tx`UPDATE florist_days SET voucher_id = ${v.id} WHERE id = ${ins[0].id}`;
    await auditBy(tx, actor, 'create', 'florist_day', ins[0].id, { store, arrangement });
    return r.vat;
  });
}

/** Förmedlad order: 'out' = vi tog emot betalningen och nätverket levererar, 'in' = vi levererar åt nätverket */
export async function addNetworkOrder(actor: Actor, input: Record<string, unknown>) {
  const kind = str(input, 'kind');
  if (kind !== 'out' && kind !== 'in') throw new ValidationError('Välj riktning');
  const ref = str(input, 'ref', { required: true, label: 'Ordernummer', max: 40 }); const recipient = str(input, 'recipient', { required: true, label: 'Mottagare', max: 200 });
  const d = past(input, 'order_on', 'Datum'); const gross = amt(input, 'gross', 'orderbeloppet inklusive moms');
  const commission = kind === 'out' ? amt(input, 'commission', 'provisionen', false) : 0;
  if (commission >= gross) throw new ValidationError('Provisionen måste vara mindre än orderbeloppet');
  const bank = kind === 'out' ? bankOf(input) : 0;
  return sql.begin(async (tx) => {
    const ins = await tx<{ id: number }[]>`INSERT INTO florist_network_orders (company_id, kind, ref, recipient, order_on, gross, commission) VALUES (${actor.companyId}, ${kind}, ${ref}, ${recipient}, ${d}, ${gross}, ${commission})
      ON CONFLICT (company_id, kind, ref) DO NOTHING RETURNING id`;
    if (!ins.length) throw new ConflictError('Ordernumret finns redan');
    const lines = kind === 'out' ? outgoingLines({ gross, commission, bank }).lines : incomingLines(gross).lines;
    await ensure(tx, actor.companyId, lines);
    const v = await createVoucher(tx, { actor, date: d, description: `${kind === 'out' ? 'Förmedlad blomsterorder' : 'Levererad nätverksorder'} ${ref}: ${recipient}`, lines: fromSigned(lines), sourceType: 'florist_network_order', sourceId: ins[0].id });
    await tx`UPDATE florist_network_orders SET voucher_id = ${v.id} WHERE id = ${ins[0].id}`;
    await auditBy(tx, actor, 'create', 'florist_network_order', ins[0].id, { kind, gross, commission });
  });
}

/** Månadsavräkning mot nätverket: alla oavräknade ordrar till och med månaden */
export async function settle(actor: Actor, input: Record<string, unknown>) {
  const period = str(input, 'period');
  if (!isPeriod(period)) throw new ValidationError('Ange månad (ÅÅÅÅ-MM)');
  if (period >= today().slice(0, 7)) throw new ValidationError('Månaden är inte slut än');
  const fee = amt(input, 'fee', 'nätverkets avgift', false); const bank = bankOf(input);
  return sql.begin(async (tx) => {
    await tx`SELECT pg_advisory_xact_lock(hashtext(${'florist_settle:' + actor.companyId}))`;
    const open = await tx<NetOrder[]>`SELECT id, kind, ref, recipient, to_char(order_on,'YYYY-MM-DD') AS order_on, gross::float8 AS gross, commission::float8 AS commission, settlement_id
      FROM florist_network_orders WHERE company_id = ${actor.companyId} AND settlement_id IS NULL AND order_on <= ${monthEnd(period)} FOR UPDATE`;
    if (!open.length && !fee) throw new ValidationError('Det finns inga ordrar att avräkna');
    const debt = open.filter((o) => o.kind === 'out').reduce((s, o) => s + o.gross - o.commission, 0), receivable = open.filter((o) => o.kind === 'in').reduce((s, o) => s + o.gross, 0);
    const ins = await tx<{ id: number }[]>`INSERT INTO florist_settlements (company_id, period, debt, receivable, fee) VALUES (${actor.companyId}, ${period}, ${debt}, ${receivable}, ${fee}) ON CONFLICT (company_id, period) DO NOTHING RETURNING id`;
    if (!ins.length) throw new ConflictError('Månaden är redan avräknad');
    const r = settleLines({ debt, receivable, fee, bank });
    if (r.lines.length < 2) throw new ValidationError('Avräkningen blir noll');
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: monthEnd(period), description: `Avräkning blomsternätverk ${period}`, lines: fromSigned(r.lines), sourceType: 'florist_settlement', sourceId: ins[0].id });
    await tx`UPDATE florist_settlements SET voucher_id = ${v.id} WHERE id = ${ins[0].id}`;
    if (open.length) await tx`UPDATE florist_network_orders SET settlement_id = ${ins[0].id} WHERE id IN ${tx(open.map((o) => o.id))}`;
    await auditBy(tx, actor, 'settle', 'florist_settlement', ins[0].id, { debt, receivable, fee });
    return r.net;
  });
}

/** Svinn: skrivs av från lagret till inköpsvärde. Returnerar månadens svinnandel. */
export async function addWaste(actor: Actor, input: Record<string, unknown>) {
  const d = past(input, 'day', 'Datum'); const cost = amt(input, 'cost', 'svinnet till inköpsvärde'); const note = str(input, 'note', { max: 200 });
  return sql.begin(async (tx) => {
    const [row] = await tx<{ id: number }[]>`INSERT INTO florist_waste (company_id, day, cost, note) VALUES (${actor.companyId}, ${d}, ${cost}, ${note}) RETURNING id`;
    const lines = wasteLines(cost);
    await ensure(tx, actor.companyId, lines);
    const v = await createVoucher(tx, { actor, date: d, description: `Svinn blommor${note ? ': ' + note : ''}`, lines: fromSigned(lines), sourceType: 'florist_waste', sourceId: row.id });
    await tx`UPDATE florist_waste SET voucher_id = ${v.id} WHERE id = ${row.id}`;
    await auditBy(tx, actor, 'create', 'florist_waste', row.id, { cost });
    return (await monthWaste(tx, actor.companyId, d.slice(0, 7))).share;
  });
}

/** Att göra: förra månadens nätverksordrar är inte avräknade */
export async function todoCount(companyId: number) {
  const prev = prevPeriod(today());
  const [r] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM florist_network_orders WHERE company_id = ${companyId} AND settlement_id IS NULL AND order_on <= ${monthEnd(prev)}`;
  return r.n > 0 ? 1 : 0;
}
