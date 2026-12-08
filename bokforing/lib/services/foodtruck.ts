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
import { ACCOUNTS, FEE_KINDS, type FeeKind, countLines, dayLines, feeLines, feeNet, parseShare, purchaseLines, wasteLines } from '@/lib/foodtruck';

const NAMES: Record<number, string> = { [ACCOUNTS.food]: 'Försäljning mat och glass, 12 % moms', [ACCOUNTS.goods]: 'Försäljning alkohol och övriga varor, 25 % moms', [ACCOUNTS.stock]: 'Lager råvaror',
  [ACCOUNTS.cogs]: 'Förbrukade råvaror', [ACCOUNTS.waste]: 'Svinn råvaror', [ACCOUNTS.pitch]: 'Platsavgifter evenemang', [ACCOUNTS.vat12]: 'Utgående moms 12 %', [ACCOUNTS.vat25]: 'Utgående moms 25 %', [ACCOUNTS.inVat]: 'Ingående moms' };
const ensure = async (tx: Tx, companyId: number, lines: { account: number }[]) => { for (const l of lines) if (NAMES[l.account]) await tx`INSERT INTO accounts (company_id, number, name) VALUES (${companyId}, ${l.account}, ${NAMES[l.account]}) ON CONFLICT DO NOTHING`; };
const bankOf = (input: Record<string, unknown>) => { const b = int(input, 'bank_account', 'Bankkonto'); if (b < 1900 || b > 1999) throw new ValidationError('Välj ett bankkonto (19xx)'); return b; };
const amt = (input: Record<string, unknown>, k: string, label: string, required = true) => { const s = str(input, k); if (!s) { if (required) throw new ValidationError(`Ange ${label}`); return 0; } const a = parseAmount(s); if (a == null || a < 0 || (required && a === 0)) throw new ValidationError(`Ogiltigt belopp: ${label}`); return a; };
const past = (input: Record<string, unknown>, k: string, label: string) => { const d = date(input, k, label); if (d > today()) throw new ValidationError('Datum framåt i tiden'); return d; };
export const FEE_DUE_DAYS = 7;
type Place = { id: number; name: string; fee_kind: FeeKind; fixed_fee: number; share: number; fee_paid_on: string | null; fee_net: number | null };
const PCOLS = sql`id, name, fee_kind, fixed_fee::float8 AS fixed_fee, share, to_char(fee_paid_on,'YYYY-MM-DD') AS fee_paid_on, fee_net::float8 AS fee_net`;
const stockValue = async (db: Tx | typeof sql, companyId: number) => (await db<{ v: number }[]>`SELECT coalesce(sum(amount),0)::float8 AS v FROM fk_stock WHERE company_id = ${companyId}`)[0].v;
/** Lagerhändelser får inte dateras före senaste inventeringen – lagervärdet gäller från den */
async function afterCount(tx: Tx, companyId: number, d: string) {
  const [c] = await tx<{ day: string | null }[]>`SELECT to_char(max(day),'YYYY-MM-DD') AS day FROM fk_stock WHERE company_id = ${companyId} AND kind = 'count'`;
  if (c.day && d < c.day) throw new ValidationError(`Senaste inventeringen är ${c.day}`);
}
const kr = (o: number) => (o / 100).toFixed(2).replace('.', ',');

export async function overview(companyId: number) {
  const t = today();
  const [places, totals, days, stock, moves] = await Promise.all([
    sql<Place[]>`SELECT ${PCOLS} FROM fk_places WHERE company_id = ${companyId} ORDER BY name`,
    sql<{ place_id: number; days: number; net: number; gross: number; last: string }[]>`SELECT place_id, count(*)::int AS days, sum(net)::float8 AS net, sum(food + goods)::float8 AS gross, to_char(max(day),'YYYY-MM-DD') AS last
      FROM fk_days WHERE company_id = ${companyId} GROUP BY place_id`,
    sql<{ id: number; place: string; day: string; food: number; goods: number }[]>`SELECT d.id, p.name AS place, to_char(d.day,'YYYY-MM-DD') AS day, d.food::float8 AS food, d.goods::float8 AS goods FROM fk_days d JOIN fk_places p ON p.id = d.place_id
      WHERE d.company_id = ${companyId} ORDER BY d.day DESC, d.id DESC LIMIT 30`,
    stockValue(sql, companyId),
    sql<{ id: number; kind: string; what: string; amount: number; day: string }[]>`SELECT id, kind, what, amount::float8 AS amount, to_char(day,'YYYY-MM-DD') AS day FROM fk_stock WHERE company_id = ${companyId} ORDER BY day DESC, id DESC LIMIT 20`,
  ]);
  const tot = new Map(totals.map((x) => [x.place_id, x]));
  return { stock, days, moves, places: places.map((p) => { const x = tot.get(p.id); const net = x?.net ?? 0;
    const fee = p.fee_net ?? feeNet(p.fee_kind, p.fixed_fee, p.share, net);
    return { ...p, days: x?.days ?? 0, net, gross: x?.gross ?? 0, perDay: x?.days ? Math.round(net / x.days) : 0, fee, afterFee: net - fee, last: x?.last ?? null,
      feeDue: p.fee_kind !== 'none' && !p.fee_paid_on && !!x && x.last < addDays(t, -FEE_DUE_DAYS) }; }) };
}

export async function addPlace(actor: Actor, input: Record<string, unknown>) {
  const name = str(input, 'name', { required: true, label: 'Plats eller evenemang', max: 100 }); const kind = str(input, 'fee_kind') as FeeKind; if (!(kind in FEE_KINDS)) throw new ValidationError('Välj typ av avgift');
  const fixed = kind === 'fixed' ? amt(input, 'fixed_fee', 'platsavgiften exklusive moms') : 0;
  const share = kind === 'share' ? parseShare(str(input, 'share')) : 0; if (share == null || (kind === 'share' && share === 0)) throw new ValidationError('Ange arrangörens andel i procent');
  const [ins] = await sql<{ id: number }[]>`INSERT INTO fk_places (company_id, name, fee_kind, fixed_fee, share) VALUES (${actor.companyId}, ${name}, ${kind}, ${fixed}, ${share}) ON CONFLICT (company_id, name) DO NOTHING RETURNING id`;
  if (!ins) throw new ConflictError(`Det finns redan en plats som heter ${name}`);
  await auditBy(sql, actor, 'add_place', 'fk_place', ins.id, { kind, fixed, share });
  return name;
}

/** Dagskassa per plats: mat och glass 12 %, alkohol och övriga varor 25 % */
export async function day(actor: Actor, input: Record<string, unknown>) {
  const placeId = int(input, 'place_id', 'Plats'); const food = amt(input, 'food', 'mat och glass', false), goods = amt(input, 'goods', 'alkohol och övriga varor', false);
  if (!food && !goods) throw new ValidationError('Ange dagens försäljning'); const d = past(input, 'day', 'Datum'); const bank = bankOf(input);
  return sql.begin(async (tx) => {
    const [p] = await tx<Place[]>`SELECT ${PCOLS} FROM fk_places WHERE id = ${placeId} AND company_id = ${actor.companyId} FOR UPDATE`;
    if (!p) throw new NotFoundError('Platsen finns inte'); if (p.fee_paid_on) throw new ConflictError(`Arrangörens avgift för ${p.name} är redan avräknad`);
    const r = dayLines({ food, goods, bank }); const net = food + goods - r.vat;
    const [ins] = await tx<{ id: number }[]>`INSERT INTO fk_days (company_id, place_id, day, food, goods, net) VALUES (${actor.companyId}, ${placeId}, ${d}, ${food}, ${goods}, ${net}) ON CONFLICT (place_id, day) DO NOTHING RETURNING id`;
    if (!ins) throw new ConflictError(`Dagskassan för ${p.name} ${d} är redan bokförd`);
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `Dagskassa ${p.name} ${d}`, lines: fromSigned(r.lines), sourceType: 'foodtruck_day', sourceId: ins.id });
    await tx`UPDATE fk_days SET voucher_id = ${v.id} WHERE id = ${ins.id}`;
    await auditBy(tx, actor, 'day', 'fk_day', ins.id, { food, goods });
    return r.vat;
  });
}

/** Arrangörens avgift: fast belopp eller andel av försäljningen exklusive moms, med 25 % moms */
export async function settleFee(actor: Actor, id: number, input: Record<string, unknown>) {
  const d = past(input, 'date', 'Betald'); const bank = bankOf(input);
  return sql.begin(async (tx) => {
    const [p] = await tx<Place[]>`SELECT ${PCOLS} FROM fk_places WHERE id = ${id} AND company_id = ${actor.companyId} FOR UPDATE`;
    if (!p) throw new NotFoundError('Platsen finns inte'); if (p.fee_kind === 'none') throw new ConflictError('Platsen har ingen avgift'); if (p.fee_paid_on) throw new ConflictError('Avgiften är redan avräknad');
    const [s] = await tx<{ net: number }[]>`SELECT coalesce(sum(net),0)::float8 AS net FROM fk_days WHERE place_id = ${id}`;
    const net = feeNet(p.fee_kind, p.fixed_fee, p.share, s.net); if (net <= 0) throw new ConflictError('Det finns ingen försäljning att räkna avgiften på');
    const r = feeLines(net, bank); await ensure(tx, actor.companyId, r.lines);
    await createVoucher(tx, { actor, date: d, description: `Platsavgift ${p.name}${p.fee_kind === 'share' ? ` (${String(p.share / 10).replace('.', ',')} % av ${kr(s.net)} kr)` : ''}`, lines: fromSigned(r.lines), sourceType: 'foodtruck_fee', sourceId: id });
    await tx`UPDATE fk_places SET fee_paid_on = ${d}, fee_net = ${net} WHERE id = ${id}`;
    await auditBy(tx, actor, 'settle_fee', 'fk_place', id, { net });
    return r.gross;
  });
}

export async function purchase(actor: Actor, input: Record<string, unknown>) {
  const what = str(input, 'what', { required: true, label: 'Vad', max: 200 }); const gross = amt(input, 'gross', 'beloppet inklusive moms'); const rate = int(input, 'rate', 'Momssats');
  if (![0, 6, 12, 25].includes(rate)) throw new ValidationError('Ogiltig momssats'); const d = past(input, 'day', 'Datum'); const bank = bankOf(input);
  return sql.begin(async (tx) => {
    const r = purchaseLines(gross, rate, bank);
    const [ins] = await tx<{ id: number }[]>`INSERT INTO fk_stock (company_id, kind, what, amount, day) VALUES (${actor.companyId}, 'purchase', ${what}, ${r.net}, ${d}) RETURNING id`;
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `Råvaror: ${what}`, lines: fromSigned(r.lines), sourceType: 'foodtruck_purchase', sourceId: ins.id });
    await tx`UPDATE fk_stock SET voucher_id = ${v.id} WHERE id = ${ins.id}`;
    await auditBy(tx, actor, 'purchase', 'fk_stock', ins.id, { net: r.net });
    return r.net;
  });
}

export async function waste(actor: Actor, input: Record<string, unknown>) {
  const what = str(input, 'what', { required: true, label: 'Vad', max: 200 }); const cost = amt(input, 'cost', 'värdet'); const d = past(input, 'day', 'Datum');
  return sql.begin(async (tx) => {
    await tx`SELECT pg_advisory_xact_lock(hashtext(${'foodtruck_stock:' + actor.companyId}))`;
    await afterCount(tx, actor.companyId, d);
    const stock = await stockValue(tx, actor.companyId); if (cost > stock) throw new ConflictError(`Lagret är bara värt ${kr(stock)} kr`);
    const [ins] = await tx<{ id: number }[]>`INSERT INTO fk_stock (company_id, kind, what, amount, day) VALUES (${actor.companyId}, 'waste', ${what}, ${-cost}, ${d}) RETURNING id`;
    const l = wasteLines(cost); await ensure(tx, actor.companyId, l);
    const v = await createVoucher(tx, { actor, date: d, description: `Svinn: ${what}`, lines: fromSigned(l), sourceType: 'foodtruck_waste', sourceId: ins.id });
    await tx`UPDATE fk_stock SET voucher_id = ${v.id} WHERE id = ${ins.id}`;
    await auditBy(tx, actor, 'waste', 'fk_stock', ins.id, { cost });
    return cost;
  });
}

/** Inventering: skillnaden mot bokfört lager är förbrukning (eller, om negativ, en rättelse uppåt) */
export async function count(actor: Actor, input: Record<string, unknown>) {
  const counted = amt(input, 'counted', 'räknat lagervärde', false); const d = past(input, 'day', 'Datum');
  return sql.begin(async (tx) => {
    await tx`SELECT pg_advisory_xact_lock(hashtext(${'foodtruck_stock:' + actor.companyId}))`;
    await afterCount(tx, actor.companyId, d);
    const book = await stockValue(tx, actor.companyId); const used = book - counted; const l = countLines(book, counted);
    const [ins] = await tx<{ id: number }[]>`INSERT INTO fk_stock (company_id, kind, what, amount, day) VALUES (${actor.companyId}, 'count', 'Inventering', ${-used}, ${d}) RETURNING id`;
    if (l.length) { await ensure(tx, actor.companyId, l);
      const v = await createVoucher(tx, { actor, date: d, description: `Inventering råvarulager ${d}`, lines: fromSigned(l), sourceType: 'foodtruck_count', sourceId: ins.id });
      await tx`UPDATE fk_stock SET voucher_id = ${v.id} WHERE id = ${ins.id}`; }
    await auditBy(tx, actor, 'count', 'fk_stock', ins.id, { book, counted });
    return used;
  });
}

/** Att göra: platser med avgift där sista försäljningsdagen var för mer än en vecka sedan men avgiften inte avräknats */
export async function todoCount(companyId: number) { return (await overview(companyId)).places.filter((p) => p.feeDue).length; }
