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
import { normalizePersonalNumber } from '@/lib/validate';
import { maskPnr } from '@/lib/cleaning';
import { ACCOUNTS, PURCHASES, SALES, UNCOLLECTED_DAYS, type Purchase, type Sale, collectLines, depositLines, fineGrams, fineness, purchaseLines, saleLines } from '@/lib/jeweller';
import { normVatNo, validVatNo } from '@/lib/scrapyard';

const NAMES: Record<number, string> = { [ACCOUNTS.repair]: 'Reparationer guld och ur, 25 % moms', [ACCOUNTS.jewellery]: 'Försäljning smycken och ur, 25 % moms', [ACCOUNTS.investment]: 'Försäljning investeringsguld, momsfri',
  [ACCOUNTS.refinery]: 'Försäljning guldmaterial, omvänd skattskyldighet', [ACCOUNTS.vmbSales]: 'Försäljning VMB-varor', [ACCOUNTS.vmbPurchases]: 'Inköp VMB-varor', [ACCOUNTS.melt]: 'Inköp smältguld från privatpersoner',
  [ACCOUNTS.investPurchase]: 'Inköp investeringsguld', [ACCOUNTS.deposit]: 'Förskott reparationer', [ACCOUNTS.vat25]: 'Utgående moms 25 %', [ACCOUNTS.receivable]: 'Kundfordringar' };
const ensure = async (tx: Tx, companyId: number, lines: { account: number }[]) => { for (const l of lines) if (NAMES[l.account]) await tx`INSERT INTO accounts (company_id, number, name) VALUES (${companyId}, ${l.account}, ${NAMES[l.account]}) ON CONFLICT DO NOTHING`; };
const bankOf = (input: Record<string, unknown>) => { const b = int(input, 'bank_account', 'Bankkonto'); if (b < 1900 || b > 1999) throw new ValidationError('Välj ett bankkonto (19xx)'); return b; };
const amt = (input: Record<string, unknown>, k: string, label: string, required = true) => { const s = str(input, k); if (!s) { if (required) throw new ValidationError(`Ange ${label}`); return 0; } const a = parseAmount(s); if (a == null || a < 0 || (required && a === 0)) throw new ValidationError(`Ogiltigt belopp: ${label}`); return a; };
const past = (input: Record<string, unknown>, k: string, label: string) => { const d = date(input, k, label); if (d > today()) throw new ValidationError('Datum framåt i tiden'); return d; };
const gramsOf = (input: Record<string, unknown>, k: string) => { const v = Number(str(input, k).replace(/\s/g, '').replace(',', '.')); if (!Number.isFinite(v) || v <= 0 || v > 100000) throw new ValidationError('Ange vikten i gram'); return Math.round(v * 100) / 100; };
const gr = (n: number) => String(Math.round(n * 1000) / 1000).replace('.', ',');
async function meltStock(db: Tx | typeof sql, companyId: number) {
  const [s] = await db<{ g: number }[]>`SELECT ((SELECT coalesce(sum(grams * fineness / 1000.0),0) FROM jw_purchases WHERE company_id = ${companyId} AND kind = 'melt')
    - (SELECT coalesce(sum(fine_grams),0) FROM jw_sales WHERE company_id = ${companyId} AND kind = 'refinery'))::float8 AS g`;
  return Math.round(s.g * 1000) / 1000;
}

export async function overview(companyId: number) {
  const t = today();
  const [repairs, purchases, sales, melt] = await Promise.all([
    sql<{ id: number; customer: string; item: string; received_on: string; deposit: number; price: number | null; ready_on: string | null; collected_on: string | null }[]>`SELECT id, customer, item, to_char(received_on,'YYYY-MM-DD') AS received_on,
      deposit::float8 AS deposit, price::float8 AS price, to_char(ready_on,'YYYY-MM-DD') AS ready_on, to_char(collected_on,'YYYY-MM-DD') AS collected_on FROM jw_repairs
      WHERE company_id = ${companyId} AND (collected_on IS NULL OR collected_on >= ${addDays(t, -60)}) ORDER BY (collected_on IS NULL) DESC, received_on DESC, id DESC LIMIT 200`,
    sql<{ id: number; kind: Purchase; seller: string; pnr: string; item: string; grams: number; fineness: number; price: number; day: string }[]>`SELECT id, kind, seller, pnr, item, grams::float8 AS grams, fineness,
      price::float8 AS price, to_char(day,'YYYY-MM-DD') AS day FROM jw_purchases WHERE company_id = ${companyId} ORDER BY day DESC, id DESC LIMIT 50`,
    sql<{ id: number; kind: Sale; buyer: string; vat_no: string | null; item: string; amount: number; day: string }[]>`SELECT id, kind, buyer, vat_no, item, amount::float8 AS amount, to_char(day,'YYYY-MM-DD') AS day
      FROM jw_sales WHERE company_id = ${companyId} ORDER BY day DESC, id DESC LIMIT 50`,
    meltStock(sql, companyId),
  ]);
  return { melt, sales, purchases: purchases.map((p) => ({ ...p, pnr: maskPnr(p.pnr) })),
    repairs: repairs.map((r) => ({ ...r, late: !!r.ready_on && !r.collected_on && r.ready_on < addDays(t, -UNCOLLECTED_DAYS) })) };
}

/** Inlämnad reparation, med eventuellt förskott */
export async function receiveRepair(actor: Actor, input: Record<string, unknown>) {
  const customer = str(input, 'customer', { required: true, label: 'Kund', max: 200 }); const item = str(input, 'item', { required: true, label: 'Vad som ska lagas', max: 200 });
  const deposit = amt(input, 'deposit', 'förskottet', false); const d = past(input, 'received_on', 'Inlämnad'); const bank = deposit ? bankOf(input) : 1930;
  return sql.begin(async (tx) => {
    const [ins] = await tx<{ id: number }[]>`INSERT INTO jw_repairs (company_id, customer, item, received_on, deposit) VALUES (${actor.companyId}, ${customer}, ${item}, ${d}, ${deposit}) RETURNING id`;
    if (deposit) { const l = depositLines(deposit, bank); await ensure(tx, actor.companyId, l);
      await createVoucher(tx, { actor, date: d, description: `Förskott reparation ${item}: ${customer}`, lines: fromSigned(l), sourceType: 'jeweller_deposit', sourceId: ins.id }); }
    await auditBy(tx, actor, 'receive', 'jw_repair', ins.id, { deposit });
    return ins.id;
  });
}

/** Reparationen är klar: priset sätts och kunden kan hämta */
export async function readyRepair(actor: Actor, id: number, input: Record<string, unknown>) {
  const price = amt(input, 'price', 'priset inklusive moms'); const d = past(input, 'date', 'Klar');
  const [r] = await sql<{ item: string }[]>`UPDATE jw_repairs SET price = ${price}, ready_on = ${d} WHERE id = ${id} AND company_id = ${actor.companyId} AND collected_on IS NULL AND deposit <= ${price} AND received_on <= ${d} RETURNING item`;
  if (!r) throw new ConflictError('Reparationen finns inte, är redan hämtad, är klar före inlämningen eller förskottet är större än priset');
  await auditBy(sql, actor, 'ready', 'jw_repair', id, { price });
  return r.item;
}

export async function collectRepair(actor: Actor, id: number, input: Record<string, unknown>) {
  const d = past(input, 'date', 'Hämtad'); const bank = bankOf(input);
  return sql.begin(async (tx) => {
    const [r] = await tx<{ customer: string; item: string; deposit: number; price: number | null; ready_on: string | null; collected_on: string | null }[]>`SELECT customer, item, deposit::float8 AS deposit, price::float8 AS price,
      to_char(ready_on,'YYYY-MM-DD') AS ready_on, to_char(collected_on,'YYYY-MM-DD') AS collected_on FROM jw_repairs WHERE id = ${id} AND company_id = ${actor.companyId} FOR UPDATE`;
    if (!r) throw new NotFoundError('Reparationen finns inte');
    if (r.collected_on) throw new ConflictError('Reparationen är redan hämtad');
    if (r.price == null || !r.ready_on) throw new ConflictError('Markera reparationen som klar med pris först');
    if (d < r.ready_on) throw new ValidationError('Hämtdatum före klardatum');
    const c = collectLines(r.price, r.deposit, bank); await ensure(tx, actor.companyId, c.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `Reparation ${r.item}: ${r.customer}`, lines: fromSigned(c.lines), sourceType: 'jeweller_repair', sourceId: id });
    await tx`UPDATE jw_repairs SET collected_on = ${d}, voucher_id = ${v.id} WHERE id = ${id}`;
    await auditBy(tx, actor, 'collect', 'jw_repair', id, { price: r.price });
    return c.due;
  });
}

/** Inköp från privatperson utan moms – personnummer och legitimation krävs */
export async function purchase(actor: Actor, input: Record<string, unknown>) {
  const kind = str(input, 'kind') as Purchase; if (!(kind in PURCHASES)) throw new ValidationError('Välj typ av inköp');
  const seller = str(input, 'seller', { required: true, label: 'Säljare', max: 200 });
  const pnr = normalizePersonalNumber(str(input, 'pnr', { required: true, label: 'Säljarens personnummer', max: 20 })); if (!pnr) throw new ValidationError('Ogiltigt personnummer');
  const idDoc = str(input, 'id_doc', { required: true, label: 'Legitimation (typ och nummer)', max: 100 }); const item = str(input, 'item', { required: true, label: 'Vad som köps', max: 200 });
  const grams = gramsOf(input, 'grams'); const fine = fineness(str(input, 'fineness')); if (!fine) throw new ValidationError('Ange halten i karat (t.ex. 18) eller tusendelar (750)');
  const price = amt(input, 'price', 'priset'); const d = past(input, 'day', 'Datum'); const bank = bankOf(input);
  return sql.begin(async (tx) => {
    const [ins] = await tx<{ id: number }[]>`INSERT INTO jw_purchases (company_id, kind, seller, pnr, id_doc, item, grams, fineness, price, day) VALUES (${actor.companyId}, ${kind}, ${seller}, ${pnr}, ${idDoc}, ${item}, ${grams}, ${fine}, ${price}, ${d}) RETURNING id`;
    const l = purchaseLines(kind, price, bank); await ensure(tx, actor.companyId, l);
    const v = await createVoucher(tx, { actor, date: d, description: `Inköp ${item} (${gr(grams)} g, ${fine}/1000) från privatperson ${maskPnr(pnr)}`, lines: fromSigned(l), sourceType: 'jeweller_purchase', sourceId: ins.id });
    await tx`UPDATE jw_purchases SET voucher_id = ${v.id} WHERE id = ${ins.id}`;
    await auditBy(tx, actor, 'purchase', 'jw_purchase', ins.id, { kind, price });
    return fineGrams(grams, fine);
  });
}

/** Försäljning: nytt 25 %, begagnat inom VMB, investeringsguld momsfritt, guld till affinör med omvänd skattskyldighet */
export async function sell(actor: Actor, input: Record<string, unknown>) {
  const kind = str(input, 'kind') as Sale; if (!(kind in SALES)) throw new ValidationError('Välj typ av försäljning');
  const buyer = str(input, 'buyer', { required: true, label: 'Köpare', max: 200 }); const item = str(input, 'item', { required: true, label: 'Vad som säljs', max: 200 });
  const amount = amt(input, 'amount', 'beloppet'); const d = past(input, 'day', 'Datum'); const bank = kind === 'refinery' ? 1930 : bankOf(input);
  let vatNo: string | null = null; let fg: number | null = null;
  if (kind === 'refinery') {
    vatNo = normVatNo(str(input, 'vat_no', { required: true, label: 'Affinörens momsregistreringsnummer', max: 20 })); if (!validVatNo(vatNo)) throw new ValidationError('Ange affinörens svenska momsregistreringsnummer (SE + 12 siffror)');
    const v = Number(str(input, 'fine_grams').replace(/\s/g, '').replace(',', '.')); if (!Number.isFinite(v) || v <= 0 || v > 100000) throw new ValidationError('Ange gram rent guld'); fg = Math.round(v * 1000) / 1000;
  }
  return sql.begin(async (tx) => {
    if (fg != null) { await tx`SELECT pg_advisory_xact_lock(hashtext(${'jeweller:' + actor.companyId}))`;
      const stock = await meltStock(tx, actor.companyId); if (fg > stock + 1e-9) throw new ConflictError(`Det finns bara ${gr(stock)} g rent smältguld i lager`); }
    const s = saleLines(kind, amount, bank);
    const [ins] = await tx<{ id: number }[]>`INSERT INTO jw_sales (company_id, kind, buyer, vat_no, item, fine_grams, amount, day) VALUES (${actor.companyId}, ${kind}, ${buyer}, ${vatNo}, ${item}, ${fg}, ${amount}, ${d}) RETURNING id`;
    await ensure(tx, actor.companyId, s.lines);
    const label = kind === 'used' ? ' (vinstmarginalbeskattning)' : kind === 'investment' ? ' (investeringsguld, momsfritt)' : kind === 'refinery' ? ` ${vatNo} – omvänd skattskyldighet` : '';
    const v = await createVoucher(tx, { actor, date: d, description: `${item}: ${buyer}${label}`, lines: fromSigned(s.lines), sourceType: 'jeweller_sale', sourceId: ins.id });
    await tx`UPDATE jw_sales SET voucher_id = ${v.id} WHERE id = ${ins.id}`;
    await auditBy(tx, actor, 'sell', 'jw_sale', ins.id, { kind, amount });
    return { kind, vat: s.vat };
  });
}

/** Att göra: klara reparationer som inte hämtats på 60 dagar */
export async function todoCount(companyId: number) {
  const [r] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM jw_repairs WHERE company_id = ${companyId} AND collected_on IS NULL AND ready_on < ${addDays(today(), -UNCOLLECTED_DAYS)}`;
  return r.n;
}
