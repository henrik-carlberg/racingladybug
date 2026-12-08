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
import { ACCOUNTS, REPORT_DAYS, SELLERS, type Seller, feeLines, normReg, normVatNo, partLines, purchaseLines, scrapLines, validVatNo } from '@/lib/scrapyard';

const NAMES: Record<number, string> = { [ACCOUNTS.purchase]: 'Inköp skrotfordon', [ACCOUNTS.rcPurchase]: 'Inköp av varor i Sverige, omvänd skattskyldighet 25 %', [ACCOUNTS.rcIn]: 'Beräknad ingående moms, omvänd skattskyldighet', [ACCOUNTS.rcOut]: 'Utgående moms omvänd skattskyldighet 25 %', [ACCOUNTS.scrap]: 'Försäljning metallskrot, omvänd skattskyldighet', [ACCOUNTS.parts]: 'Försäljning begagnade bildelar, 25 % moms',
  [ACCOUNTS.fee]: 'Mottagningsavgifter, 25 % moms', [ACCOUNTS.vat25]: 'Utgående moms 25 %', [ACCOUNTS.inVat]: 'Ingående moms', [ACCOUNTS.receivable]: 'Kundfordringar' };
const ensure = async (tx: Tx, companyId: number, lines: { account: number }[]) => { for (const l of lines) if (NAMES[l.account]) await tx`INSERT INTO accounts (company_id, number, name) VALUES (${companyId}, ${l.account}, ${NAMES[l.account]}) ON CONFLICT DO NOTHING`; };
const bankOf = (input: Record<string, unknown>) => { const b = int(input, 'bank_account', 'Bankkonto'); if (b < 1900 || b > 1999) throw new ValidationError('Välj ett bankkonto (19xx)'); return b; };
const amt = (input: Record<string, unknown>, k: string, label: string, required = true) => { const s = str(input, k); if (!s) { if (required) throw new ValidationError(`Ange ${label}`); return 0; } const a = parseAmount(s); if (a == null || a < 0 || (required && a === 0)) throw new ValidationError(`Ogiltigt belopp: ${label}`); return a; };
const past = (input: Record<string, unknown>, k: string, label: string) => { const d = date(input, k, label); if (d > today()) throw new ValidationError('Datum framåt i tiden'); return d; };
const kgOf = (input: Record<string, unknown>, k: string) => { const v = Number(str(input, k).replace(/\s/g, '').replace(',', '.')); if (!Number.isFinite(v) || v <= 0 || v > 100000) throw new ValidationError('Ange vikten i kilo'); return Math.round(v * 10) / 10; };
const kgs = (n: number) => String(Math.round(n * 10) / 10).replace('.', ',');
async function metalStock(db: Tx | typeof sql, companyId: number) {
  const [s] = await db<{ kg: number }[]>`SELECT ((SELECT coalesce(sum(weight_kg),0) FROM sy_vehicles WHERE company_id = ${companyId} AND reported_on IS NOT NULL)
    - (SELECT coalesce(sum(kg),0) FROM sy_sales WHERE company_id = ${companyId} AND kind = 'scrap'))::float8 AS kg`;
  return Math.round(s.kg * 10) / 10;
}

export async function overview(companyId: number) {
  const t = today();
  const [vehicles, sales, stock] = await Promise.all([
    sql<{ id: number; regno: string; seller: string; company_seller: boolean; received_on: string; price: number; fee: number; weight_kg: number; reported_on: string | null }[]>`SELECT id, regno, seller, company_seller,
      to_char(received_on,'YYYY-MM-DD') AS received_on, price::float8 AS price, fee::float8 AS fee, weight_kg::float8 AS weight_kg, to_char(reported_on,'YYYY-MM-DD') AS reported_on FROM sy_vehicles
      WHERE company_id = ${companyId} AND (reported_on IS NULL OR received_on >= ${addDays(t, -90)}) ORDER BY (reported_on IS NULL) DESC, received_on DESC, id DESC LIMIT 200`,
    sql<{ id: number; kind: 'scrap' | 'part'; buyer: string; vat_no: string | null; item: string; kg: number | null; amount: number; day: string }[]>`SELECT id, kind, buyer, vat_no, item, kg::float8 AS kg, amount::float8 AS amount,
      to_char(day,'YYYY-MM-DD') AS day FROM sy_sales WHERE company_id = ${companyId} ORDER BY day DESC, id DESC LIMIT 50`,
    metalStock(sql, companyId),
  ]);
  return { stock, sales, vehicles: vehicles.map((v) => ({ ...v, late: !v.reported_on && v.received_on < addDays(t, -REPORT_DAYS) })) };
}

/** Mottagning av fordon: inköp (privat utan moms, företag med moms) och eventuell mottagningsavgift */
export async function receive(actor: Actor, input: Record<string, unknown>) {
  const regno = normReg(str(input, 'regno', { required: true, label: 'Registreringsnummer', max: 20 })); if (!/^[A-Z0-9]{2,10}$/.test(regno)) throw new ValidationError('Ogiltigt registreringsnummer');
  const seller = str(input, 'seller', { required: true, label: 'Säljare', max: 200 }); const kind = str(input, 'seller_kind') as Seller; if (!(kind in SELLERS)) throw new ValidationError('Välj typ av säljare'); const company = kind !== 'private';
  const price = amt(input, 'price', 'inköpspriset', false); const invVat = kind === 'company' ? amt(input, 'vat', 'momsen på fakturan', false) : 0;
  if (invVat > Math.round(price * 20 / 100)) throw new ValidationError('Momsen kan inte vara mer än 25 % av priset exklusive moms'); const fee = amt(input, 'fee', 'mottagningsavgiften', false); const kg = kgOf(input, 'weight_kg');
  const d = past(input, 'received_on', 'Mottagen'); const bank = price ? bankOf(input) : 1930;
  return sql.begin(async (tx) => {
    const [ins] = await tx<{ id: number }[]>`INSERT INTO sy_vehicles (company_id, regno, seller, company_seller, received_on, price, fee, weight_kg) VALUES (${actor.companyId}, ${regno}, ${seller}, ${company}, ${d}, ${price}, ${fee}, ${kg})
      ON CONFLICT (company_id, regno) WHERE reported_on IS NULL DO NOTHING RETURNING id`;
    if (!ins) throw new ConflictError(`${regno} är redan mottagen och inte anmäld som skrotad`);
    let vat = 0;
    if (price) { const p = purchaseLines(kind, price, invVat, bank); vat = p.vat; await ensure(tx, actor.companyId, p.lines);
      const v = await createVoucher(tx, { actor, date: d, description: `Inköp skrotfordon ${regno}: ${seller}${kind === 'private' ? ' (privatperson, ingen moms)' : kind === 'company_rc' ? ' (omvänd skattskyldighet)' : ''}`, lines: fromSigned(p.lines), sourceType: 'scrapyard_purchase', sourceId: ins.id });
      await tx`UPDATE sy_vehicles SET voucher_id = ${v.id} WHERE id = ${ins.id}`; }
    if (fee) { const f = feeLines(fee); await ensure(tx, actor.companyId, f.lines);
      await createVoucher(tx, { actor, date: d, description: `Mottagningsavgift ${regno}: ${seller}`, lines: fromSigned(f.lines), sourceType: 'scrapyard_fee', sourceId: ins.id }); }
    await auditBy(tx, actor, 'receive', 'sy_vehicle', ins.id, { price, fee, kg });
    return { regno, vat };
  });
}

export async function report(actor: Actor, id: number, input: Record<string, unknown>) {
  const d = past(input, 'date', 'Anmäld');
  const [r] = await sql<{ regno: string }[]>`UPDATE sy_vehicles SET reported_on = ${d} WHERE id = ${id} AND company_id = ${actor.companyId} AND reported_on IS NULL AND received_on <= ${d} RETURNING regno`;
  if (!r) throw new ConflictError('Fordonet finns inte, är redan anmält eller anmälningsdatum är före mottagningen');
  await auditBy(sql, actor, 'report', 'sy_vehicle', id, { reported_on: d });
  return r.regno;
}

/** Metallskrot till företag: omvänd skattskyldighet – köparens momsregistreringsnummer krävs */
export async function sellScrap(actor: Actor, input: Record<string, unknown>) {
  const buyer = str(input, 'buyer', { required: true, label: 'Köpare', max: 200 }); const vatNo = normVatNo(str(input, 'vat_no', { required: true, label: 'Köparens momsregistreringsnummer', max: 20 }));
  if (!validVatNo(vatNo)) throw new ValidationError('Ange köparens svenska momsregistreringsnummer (SE + 12 siffror)');
  const kg = kgOf(input, 'kg'); const net = amt(input, 'net', 'beloppet'); const d = past(input, 'day', 'Fakturadatum');
  return sql.begin(async (tx) => {
    await tx`SELECT pg_advisory_xact_lock(hashtext(${'scrapyard:' + actor.companyId}))`;
    const stock = await metalStock(tx, actor.companyId);
    if (kg > stock + 1e-9) throw new ConflictError(`Det finns bara ${kgs(stock)} kg skrot från anmälda fordon`);
    const lines = scrapLines(net);
    const [ins] = await tx<{ id: number }[]>`INSERT INTO sy_sales (company_id, kind, buyer, vat_no, item, kg, amount, day) VALUES (${actor.companyId}, 'scrap', ${buyer}, ${vatNo}, 'Metallskrot', ${kg}, ${net}, ${d}) RETURNING id`;
    await ensure(tx, actor.companyId, lines);
    const v = await createVoucher(tx, { actor, date: d, description: `Metallskrot ${kgs(kg)} kg: ${buyer} ${vatNo} – omvänd skattskyldighet`, lines: fromSigned(lines), sourceType: 'scrapyard_scrap', sourceId: ins.id });
    await tx`UPDATE sy_sales SET voucher_id = ${v.id} WHERE id = ${ins.id}`;
    await auditBy(tx, actor, 'sell_scrap', 'sy_sale', ins.id, { kg, net });
    return net;
  });
}

export async function sellPart(actor: Actor, input: Record<string, unknown>) {
  const buyer = str(input, 'buyer', { required: true, label: 'Köpare', max: 200 }); const item = str(input, 'item', { required: true, label: 'Del', max: 200 });
  const gross = amt(input, 'gross', 'priset inklusive moms'); const d = past(input, 'day', 'Datum');
  return sql.begin(async (tx) => {
    const r = partLines(gross);
    const [ins] = await tx<{ id: number }[]>`INSERT INTO sy_sales (company_id, kind, buyer, item, amount, day) VALUES (${actor.companyId}, 'part', ${buyer}, ${item}, ${gross}, ${d}) RETURNING id`;
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `Begagnad del ${item}: ${buyer}`, lines: fromSigned(r.lines), sourceType: 'scrapyard_part', sourceId: ins.id });
    await tx`UPDATE sy_sales SET voucher_id = ${v.id} WHERE id = ${ins.id}`;
    await auditBy(tx, actor, 'sell_part', 'sy_sale', ins.id, { gross });
    return r.vat;
  });
}

/** Att göra: mottagna fordon som inte anmälts som skrotade inom 30 dagar */
export async function todoCount(companyId: number) {
  const [r] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM sy_vehicles WHERE company_id = ${companyId} AND reported_on IS NULL AND received_on < ${addDays(today(), -REPORT_DAYS)}`;
  return r.n;
}
