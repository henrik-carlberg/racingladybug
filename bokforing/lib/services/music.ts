import 'server-only';
import { sql, type Tx } from '@/lib/db';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors';
import { auditBy } from '@/lib/server/audit';
import { createVoucher } from '@/lib/server/ledger';
import { fromSigned } from '@/lib/ledger-lines';
import { parseAmount } from '@/lib/money';
import { addDays, today } from '@/lib/format';
import type { Actor } from './actor';
import { date, int, str } from './input';
import { ACCOUNTS, avgCost, gigLines, merchBuyLines, merchSaleLines, paidLines, parsePct, royaltyLines, tourCostLines } from '@/lib/music';

const NAMES: Record<number, string> = { [ACCOUNTS.fees]: 'Gage för framträdanden, 6 % moms', [ACCOUNTS.royalties]: 'Upphovsrättsersättningar, 6 % moms', [ACCOUNTS.royaltiesFree]: 'Upphovsrättsersättningar utan moms',
  [ACCOUNTS.merch]: 'Försäljning merchandise, 25 % moms', [ACCOUNTS.stock]: 'Lager merchandise', [ACCOUNTS.cogs]: 'Varukostnad merchandise', [ACCOUNTS.agent]: 'Agent- och bokningsprovision',
  [ACCOUNTS.tour]: 'Turnékostnader', [ACCOUNTS.receivable]: 'Kundfordringar', [ACCOUNTS.payable]: 'Leverantörsskulder', [ACCOUNTS.vat6]: 'Utgående moms 6 %', [ACCOUNTS.vat25]: 'Utgående moms 25 %', [ACCOUNTS.inVat]: 'Ingående moms' };
const ensure = async (tx: Tx, companyId: number, lines: { account: number }[]) => { for (const l of lines) if (NAMES[l.account]) await tx`INSERT INTO accounts (company_id, number, name) VALUES (${companyId}, ${l.account}, ${NAMES[l.account]}) ON CONFLICT DO NOTHING`; };
const bankOf = (input: Record<string, unknown>) => { const b = int(input, 'bank_account', 'Bankkonto'); if (b < 1900 || b > 1999) throw new ValidationError('Välj ett bankkonto (19xx)'); return b; };
const amt = (input: Record<string, unknown>, k: string, label: string, required = true) => { const s = str(input, k); if (!s) { if (required) throw new ValidationError(`Ange ${label}`); return 0; } const a = parseAmount(s); if (a == null || a < 0 || (required && a === 0)) throw new ValidationError(`Ogiltigt belopp: ${label}`); return a; };
const past = (input: Record<string, unknown>, k: string, label: string) => { const d = date(input, k, label); if (d > today()) throw new ValidationError('Datum framåt i tiden'); return d; };
export const PAY_DAYS = 30;
const kr = (o: number) => (o / 100).toFixed(2).replace('.', ',');
const tourOf = async (tx: Tx, companyId: number, id: number) => { const [t] = await tx<{ id: number; name: string }[]>`SELECT id, name FROM mu_tours WHERE id = ${id} AND company_id = ${companyId}`; if (!t) throw new NotFoundError('Turnén finns inte'); return t; };
const merchStock = async (db: Tx | typeof sql, companyId: number) => (await db<{ units: number; value: number }[]>`SELECT coalesce(sum(units),0)::int AS units, coalesce(sum(value),0)::float8 AS value FROM mu_merch WHERE company_id = ${companyId}`)[0];

export async function overview(companyId: number) {
  const t = today();
  const [tours, gigs, royalties, merch, moves] = await Promise.all([
    sql<{ id: number; name: string; budget: number; fees: number; commission: number; costs: number; gigs: number }[]>`SELECT t.id, t.name, t.budget::float8 AS budget,
      coalesce((SELECT sum(fee) FROM mu_gigs g WHERE g.tour_id = t.id),0)::float8 AS fees, coalesce((SELECT sum(commission) FROM mu_gigs g WHERE g.tour_id = t.id),0)::float8 AS commission,
      coalesce((SELECT sum(net) FROM mu_costs c WHERE c.tour_id = t.id),0)::float8 AS costs, (SELECT count(*) FROM mu_gigs g WHERE g.tour_id = t.id)::int AS gigs
      FROM mu_tours t WHERE t.company_id = ${companyId} ORDER BY t.name`,
    sql<{ id: number; venue: string; tour: string | null; day: string; fee: number; commission: number; gross: number; paid_on: string | null }[]>`SELECT g.id, g.venue, t.name AS tour, to_char(g.day,'YYYY-MM-DD') AS day, g.fee::float8 AS fee,
      g.commission::float8 AS commission, g.gross::float8 AS gross, to_char(g.paid_on,'YYYY-MM-DD') AS paid_on FROM mu_gigs g LEFT JOIN mu_tours t ON t.id = g.tour_id
      WHERE g.company_id = ${companyId} ORDER BY (g.paid_on IS NULL) DESC, g.day DESC LIMIT 60`,
    sql<{ id: number; society: string; period: string; net: number; rate: number; day: string }[]>`SELECT id, society, period, net::float8 AS net, rate, to_char(day,'YYYY-MM-DD') AS day FROM mu_royalties WHERE company_id = ${companyId} ORDER BY day DESC LIMIT 20`,
    merchStock(sql, companyId),
    sql<{ id: number; kind: string; units: number; value: number; amount: number; day: string }[]>`SELECT id, kind, units, value::float8 AS value, amount::float8 AS amount, to_char(day,'YYYY-MM-DD') AS day FROM mu_merch WHERE company_id = ${companyId} ORDER BY day DESC, id DESC LIMIT 20`,
  ]);
  return { royalties, merch, moves, tours: tours.map((x) => ({ ...x, result: x.fees - x.commission - x.costs, left: x.budget - x.costs })),
    gigs: gigs.map((g) => ({ ...g, overdue: !g.paid_on && g.day < addDays(t, -PAY_DAYS) })) };
}

export async function addTour(actor: Actor, input: Record<string, unknown>) {
  const name = str(input, 'name', { required: true, label: 'Turné', max: 100 }); const budget = amt(input, 'budget', 'kostnadsbudget', false);
  const [ins] = await sql<{ id: number }[]>`INSERT INTO mu_tours (company_id, name, budget) VALUES (${actor.companyId}, ${name}, ${budget}) ON CONFLICT (company_id, name) DO NOTHING RETURNING id`;
  if (!ins) throw new ConflictError(`Det finns redan en turné som heter ${name}`);
  await auditBy(sql, actor, 'add_tour', 'mu_tour', ins.id, { budget });
  return name;
}

/** Spelning: gaget faktureras arrangören med 6 % moms, agentens provision bokas som leverantörsskuld */
export async function gig(actor: Actor, input: Record<string, unknown>) {
  const venue = str(input, 'venue', { required: true, label: 'Arrangör eller scen', max: 200 }); const fee = amt(input, 'fee', 'gaget exklusive moms'); const d = past(input, 'day', 'Spelning');
  const pct = parsePct(str(input, 'agent_pct')); if (pct == null) throw new ValidationError('Ange agentens provision (0–50 %)');
  const tourId = str(input, 'tour_id') ? int(input, 'tour_id', 'Turné') : null;
  return sql.begin(async (tx) => {
    const tour = tourId ? await tourOf(tx, actor.companyId, tourId) : null;
    const r = gigLines(fee, pct);
    const [ins] = await tx<{ id: number }[]>`INSERT INTO mu_gigs (company_id, tour_id, venue, day, fee, agent_pct, commission, gross) VALUES (${actor.companyId}, ${tour?.id ?? null}, ${venue}, ${d}, ${fee}, ${pct}, ${r.commission}, ${r.gross}) RETURNING id`;
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `Gage ${venue}${tour ? ` (${tour.name})` : ''}${r.commission ? `, agentprovision ${String(pct / 10).replace('.', ',')} %` : ''}`, lines: fromSigned(r.lines), sourceType: 'music_gig', sourceId: ins.id });
    await tx`UPDATE mu_gigs SET voucher_id = ${v.id} WHERE id = ${ins.id}`;
    await auditBy(tx, actor, 'gig', 'mu_gig', ins.id, { fee, pct });
    return r.gross;
  });
}

export async function paid(actor: Actor, id: number, input: Record<string, unknown>) {
  const d = past(input, 'date', 'Betald'); const bank = bankOf(input);
  return sql.begin(async (tx) => {
    const [g] = await tx<{ venue: string; gross: number; day: string; paid_on: string | null }[]>`SELECT venue, gross::float8 AS gross, to_char(day,'YYYY-MM-DD') AS day, to_char(paid_on,'YYYY-MM-DD') AS paid_on FROM mu_gigs
      WHERE id = ${id} AND company_id = ${actor.companyId} FOR UPDATE`;
    if (!g) throw new NotFoundError('Spelningen finns inte'); if (g.paid_on) throw new ConflictError('Gaget är redan betalt'); if (d < g.day) throw new ValidationError('Betalning före spelningen');
    const l = paidLines(g.gross, bank); await ensure(tx, actor.companyId, l);
    await createVoucher(tx, { actor, date: d, description: `Betalt gage ${g.venue}`, lines: fromSigned(l), sourceType: 'music_paid', sourceId: id });
    await tx`UPDATE mu_gigs SET paid_on = ${d} WHERE id = ${id}`;
    await auditBy(tx, actor, 'paid', 'mu_gig', id, { gross: g.gross });
    return g.gross;
  });
}

/** Upphovsrättsersättning från en organisation för en period, med 6 % moms eller utan moms */
export async function royalty(actor: Actor, input: Record<string, unknown>) {
  const society = str(input, 'society', { required: true, label: 'Organisation', max: 100 }); const period = str(input, 'period', { required: true, label: 'Period', max: 20 });
  const net = amt(input, 'net', 'ersättningen exklusive moms'); const rate = int(input, 'rate', 'Moms'); if (rate !== 0 && rate !== 6) throw new ValidationError('Välj 6 % eller ingen moms');
  const d = past(input, 'day', 'Utbetald'); const bank = bankOf(input);
  return sql.begin(async (tx) => {
    const r = royaltyLines(net, rate, bank);
    const [ins] = await tx<{ id: number }[]>`INSERT INTO mu_royalties (company_id, society, period, net, rate, day) VALUES (${actor.companyId}, ${society}, ${period}, ${net}, ${rate}, ${d}) ON CONFLICT (company_id, society, period) DO NOTHING RETURNING id`;
    if (!ins) throw new ConflictError(`Ersättningen från ${society} för ${period} är redan bokförd`);
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `Upphovsrättsersättning ${society} ${period}`, lines: fromSigned(r.lines), sourceType: 'music_royalty', sourceId: ins.id });
    await tx`UPDATE mu_royalties SET voucher_id = ${v.id} WHERE id = ${ins.id}`;
    await auditBy(tx, actor, 'royalty', 'mu_royalty', ins.id, { net, rate });
    return r.vat;
  });
}

export async function buyMerch(actor: Actor, input: Record<string, unknown>) {
  const units = int(input, 'units', 'Antal'); if (units < 1 || units > 100000) throw new ValidationError('Ange antal (1–100 000)'); const gross = amt(input, 'gross', 'beloppet inklusive moms');
  const d = past(input, 'day', 'Datum'); const bank = bankOf(input);
  return sql.begin(async (tx) => {
    await tx`SELECT pg_advisory_xact_lock(hashtext(${'music_merch:' + actor.companyId}))`;
    const r = merchBuyLines(gross, bank);
    const [ins] = await tx<{ id: number }[]>`INSERT INTO mu_merch (company_id, kind, units, value, amount, day) VALUES (${actor.companyId}, 'purchase', ${units}, ${r.net}, ${gross}, ${d}) RETURNING id`;
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `Inköp merchandise ${units} st`, lines: fromSigned(r.lines), sourceType: 'music_merch', sourceId: ins.id });
    await tx`UPDATE mu_merch SET voucher_id = ${v.id} WHERE id = ${ins.id}`;
    await auditBy(tx, actor, 'buy_merch', 'mu_merch', ins.id, { units, net: r.net });
    return r.net;
  });
}

export async function sellMerch(actor: Actor, input: Record<string, unknown>) {
  const units = int(input, 'units', 'Antal'); if (units < 1) throw new ValidationError('Ange antal'); const gross = amt(input, 'gross', 'beloppet inklusive moms');
  const d = past(input, 'day', 'Datum'); const bank = bankOf(input);
  return sql.begin(async (tx) => {
    await tx`SELECT pg_advisory_xact_lock(hashtext(${'music_merch:' + actor.companyId}))`;
    const s = await merchStock(tx, actor.companyId); if (units > s.units) throw new ConflictError(`Det finns bara ${s.units} st i lager`);
    const cogs = avgCost(s.value, s.units, units); const r = merchSaleLines(gross, cogs, bank);
    const [ins] = await tx<{ id: number }[]>`INSERT INTO mu_merch (company_id, kind, units, value, amount, day) VALUES (${actor.companyId}, 'sale', ${-units}, ${-cogs}, ${gross}, ${d}) RETURNING id`;
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `Försäljning merchandise ${units} st (varukostnad ${kr(cogs)} kr)`, lines: fromSigned(r.lines), sourceType: 'music_merch', sourceId: ins.id });
    await tx`UPDATE mu_merch SET voucher_id = ${v.id} WHERE id = ${ins.id}`;
    await auditBy(tx, actor, 'sell_merch', 'mu_merch', ins.id, { units, gross, cogs });
    return r.vat;
  });
}

export async function tourCost(actor: Actor, id: number, input: Record<string, unknown>) {
  const what = str(input, 'what', { required: true, label: 'Vad', max: 200 }); const gross = amt(input, 'gross', 'beloppet inklusive moms'); const rate = int(input, 'rate', 'Momssats');
  if (![0, 6, 12, 25].includes(rate)) throw new ValidationError('Ogiltig momssats'); const d = past(input, 'day', 'Datum'); const bank = bankOf(input);
  return sql.begin(async (tx) => {
    const tour = await tourOf(tx, actor.companyId, id); const r = tourCostLines(gross, rate, bank);
    const [ins] = await tx<{ id: number }[]>`INSERT INTO mu_costs (company_id, tour_id, what, net, day) VALUES (${actor.companyId}, ${id}, ${what}, ${r.net}, ${d}) RETURNING id`;
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `${what} (${tour.name})`, lines: fromSigned(r.lines), sourceType: 'music_tour_cost', sourceId: ins.id });
    await tx`UPDATE mu_costs SET voucher_id = ${v.id} WHERE id = ${ins.id}`;
    await auditBy(tx, actor, 'tour_cost', 'mu_tour', id, { net: r.net });
    return r.net;
  });
}

/** Att göra: gage som inte betalats 30 dagar efter spelningen */
export async function todoCount(companyId: number) {
  const [r] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM mu_gigs WHERE company_id = ${companyId} AND paid_on IS NULL AND day < ${addDays(today(), -PAY_DAYS)}`; return r.n;
}
