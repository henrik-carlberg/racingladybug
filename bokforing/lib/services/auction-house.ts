import 'server-only';
import { sql, type Tx } from '@/lib/db';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors';
import { auditBy } from '@/lib/server/audit';
import { createVoucher } from '@/lib/server/ledger';
import { fromSigned } from '@/lib/ledger-lines';
import { parseAmount } from '@/lib/money';
import { addDays, today } from '@/lib/format';
import { bool, date, int, str } from './input';
import type { Actor } from './actor';
import { ACCOUNTS, UNSETTLED_DAYS, saleLines, settleLines } from '@/lib/auction-house';

const NAMES: Record<number, string> = { [ACCOUNTS.premium]: 'Köparprovision, 25 % moms', [ACCOUNTS.commission]: 'Säljarprovision, 25 % moms', [ACCOUNTS.outVat]: 'Utgående moms 25 %', [ACCOUNTS.consignorDebt]: 'Skuld till inlämnare', [ACCOUNTS.resaleDebt]: 'Skuld följerätt' };
const ensure = async (tx: Tx, companyId: number, lines: { account: number }[]) => { for (const l of lines) if (NAMES[l.account]) await tx`INSERT INTO accounts (company_id, number, name) VALUES (${companyId}, ${l.account}, ${NAMES[l.account]}) ON CONFLICT DO NOTHING`; };
const bankOf = (input: Record<string, unknown>) => { const b = int(input, 'bank_account', 'Bankkonto'); if (b < 1900 || b > 1999) throw new ValidationError('Välj ett bankkonto (19xx)'); return b; };
const pct = (input: Record<string, unknown>, k: string, label: string) => { const p = Number(str(input, k).replace(',', '.')); if (!str(input, k) || !Number.isFinite(p) || p < 0 || p >= 100) throw new ValidationError(`Ange ${label} i procent`); return Math.round(p * 100) / 100; };

type Lot = { id: number; lot: string; title: string; consignor: string; reserve: number; seller_pct: number; buyer_pct: number; art: boolean; protected: boolean; consigned_on: string; status: 'consigned' | 'sold' | 'returned';
  sold_on: string | null; buyer: string | null; hammer: number | null; premium: number | null; commission: number | null; vat: number | null; resale_right: number | null; consignor_share: number | null; sale_voucher_id: number | null; returned_on: string | null; settled_on: string | null };
const COLS = sql`id, lot, title, consignor, reserve::float8 AS reserve, seller_pct::float8 AS seller_pct, buyer_pct::float8 AS buyer_pct, art, protected, to_char(consigned_on,'YYYY-MM-DD') AS consigned_on, status,
  to_char(sold_on,'YYYY-MM-DD') AS sold_on, buyer, hammer::float8 AS hammer, premium::float8 AS premium, commission::float8 AS commission, vat::float8 AS vat, resale_right::float8 AS resale_right, consignor_share::float8 AS consignor_share,
  sale_voucher_id, to_char(returned_on,'YYYY-MM-DD') AS returned_on, to_char(settled_on,'YYYY-MM-DD') AS settled_on`;

export async function overview(companyId: number) {
  const lots = await sql<Lot[]>`SELECT ${COLS} FROM auction_lots WHERE company_id = ${companyId} ORDER BY (status = 'consigned') DESC, (status = 'sold' AND settled_on IS NULL) DESC, lot LIMIT 500`;
  const late = addDays(today(), -UNSETTLED_DAYS);
  const rows = lots.map((l) => ({ ...l, late: l.status === 'sold' && !l.settled_on && (l.sold_on ?? '') < late }));
  return { lots: rows, debt: rows.filter((l) => l.status === 'sold' && !l.settled_on).reduce((s, l) => s + (l.consignor_share ?? 0), 0) };
}

export async function consign(actor: Actor, input: Record<string, unknown>) {
  const lot = str(input, 'lot', { required: true, label: 'Ropnummer', max: 40 });
  const title = str(input, 'title', { required: true, label: 'Föremål', max: 200 });
  const consignor = str(input, 'consignor', { required: true, label: 'Inlämnare', max: 200 });
  const reserve = str(input, 'reserve') ? parseAmount(str(input, 'reserve')) : 0;
  if (reserve == null || reserve < 0) throw new ValidationError('Ogiltigt utropspris');
  const seller = pct(input, 'seller_pct', 'säljarprovision'), buyer = pct(input, 'buyer_pct', 'köparprovision');
  const art = bool(input, 'art');
  const on = date(input, 'consigned_on', 'Datum');
  const r = await sql<{ id: number }[]>`INSERT INTO auction_lots (company_id, lot, title, consignor, reserve, seller_pct, buyer_pct, art, protected, consigned_on)
    VALUES (${actor.companyId}, ${lot}, ${title}, ${consignor}, ${reserve}, ${seller}, ${buyer}, ${art}, ${art && bool(input, 'protected')}, ${on}) ON CONFLICT (company_id, lot) DO NOTHING RETURNING id`;
  if (!r.length) throw new ConflictError('Ropnumret finns redan');
  await auditBy(sql, actor, 'create', 'auction_lot', r[0].id, { seller, buyer, art });
}

const lock = async (tx: Tx, actor: Actor, id: number) => {
  const [l] = await tx<Lot[]>`SELECT ${COLS} FROM auction_lots WHERE id = ${id} AND company_id = ${actor.companyId} FOR UPDATE`;
  if (!l) throw new NotFoundError('Föremålet');
  return l;
};

export async function sell(actor: Actor, lotId: number, input: Record<string, unknown>) {
  const hammer = parseAmount(str(input, 'hammer'));
  if (hammer == null || hammer <= 0) throw new ValidationError('Ange klubbat pris');
  const sold = date(input, 'sold_on', 'Datum');
  const buyer = str(input, 'buyer', { label: 'Köpare', max: 200 }) || null;
  const eurRate = str(input, 'eur_rate') ? Number(str(input, 'eur_rate').replace(',', '.')) : 11;
  if (!Number.isFinite(eurRate) || eurRate < 5 || eurRate > 25) throw new ValidationError('Ogiltig eurokurs (5–25 kr per euro)');
  const bank = bankOf(input);
  return sql.begin(async (tx) => {
    const l = await lock(tx, actor, lotId);
    if (l.status !== 'consigned') throw new ConflictError('Föremålet är inte till salu');
    if (sold < l.consigned_on) throw new ValidationError('Datum före inlämningen');
    if (hammer < l.reserve) throw new ValidationError('Klubbat pris under utropspriset – återlämna eller sänk utropet med inlämnarens godkännande');
    let r;
    try { r = saleLines({ hammer, buyerPct: l.buyer_pct, sellerPct: l.seller_pct, art: l.art, protected: l.protected, year: Number(sold.slice(0, 4)), eurRate, bank }); }
    catch (e) { throw new ValidationError((e as Error).message); }
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: sold, description: `Auktion rop ${l.lot}: ${l.title}`, lines: fromSigned(r.lines), sourceType: 'auction_lot', sourceId: lotId });
    await tx`UPDATE auction_lots SET status = 'sold', sold_on = ${sold}, buyer = ${buyer}, hammer = ${hammer}, premium = ${r.premium}, commission = ${r.commission}, vat = ${r.vat}, resale_right = ${r.resaleRight}, consignor_share = ${r.share}, sale_voucher_id = ${v.id} WHERE id = ${lotId}`;
    await auditBy(tx, actor, 'sell', 'auction_lot', lotId, { hammer, share: r.share });
    return { buyerPays: r.buyerPays, vat: r.vat, share: r.share, resaleRight: r.resaleRight };
  });
}

export async function returnLot(actor: Actor, lotId: number, input: Record<string, unknown>) {
  const d = date(input, 'date', 'Datum');
  return sql.begin(async (tx) => {
    const l = await lock(tx, actor, lotId);
    if (l.status !== 'consigned') throw new ConflictError('Föremålet är redan sålt eller återlämnat');
    if (d < l.consigned_on) throw new ValidationError('Datum före inlämningen');
    await tx`UPDATE auction_lots SET status = 'returned', returned_on = ${d} WHERE id = ${lotId}`;
    await auditBy(tx, actor, 'return', 'auction_lot', lotId, {});
  });
}

/** Avräkningsnota: inlämnarens del betalas ut */
export async function settle(actor: Actor, lotId: number, input: Record<string, unknown>) {
  const d = date(input, 'date', 'Datum'); const bank = bankOf(input);
  return sql.begin(async (tx) => {
    const l = await lock(tx, actor, lotId);
    if (l.status !== 'sold') throw new ValidationError('Föremålet är inte sålt');
    if (l.settled_on) throw new ConflictError('Avräkningen är redan betald');
    if (d < l.sold_on!) throw new ValidationError('Datum före auktionen');
    if (l.consignor_share) {
      const lines = settleLines(l.consignor_share, bank);
      await ensure(tx, actor.companyId, lines);
      await createVoucher(tx, { actor, date: d, description: `Avräkning rop ${l.lot} till ${l.consignor}`, lines: fromSigned(lines), sourceType: 'auction_settlement', sourceId: lotId });
    }
    await tx`UPDATE auction_lots SET settled_on = ${d} WHERE id = ${lotId}`;
    await auditBy(tx, actor, 'settle', 'auction_lot', lotId, { share: l.consignor_share });
    return l.consignor_share ?? 0;
  });
}

/** Att göra: sålda föremål där inlämnaren inte fått betalt inom 30 dagar */
export async function todoCount(companyId: number) {
  const [r] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM auction_lots WHERE company_id = ${companyId} AND status = 'sold' AND settled_on IS NULL AND sold_on < ${addDays(today(), -UNSETTLED_DAYS)}`;
  return r.n;
}
