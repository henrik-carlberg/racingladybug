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
import { maskPnr, validPnr } from '@/lib/cleaning';
import { RC_VAT_IN, RC_VAT_OUT } from '@/lib/purchase-rc';
import { ACCOUNTS, PAYMENTS, amountOf, margin, parseKg, purchaseLines, saleLines, type Payment } from '@/lib/recycling';

const NAMES: Record<number, string> = { [ACCOUNTS.companyPurchase]: 'Inköp varor med omvänd skattskyldighet', [ACCOUNTS.privatePurchase]: 'Inköp skrot från privatpersoner',
  [ACCOUNTS.sales]: 'Försäljning skrot och metaller, omvänd skattskyldighet', [ACCOUNTS.receivable]: 'Kundfordringar', [RC_VAT_IN]: 'Ingående moms omvänd skattskyldighet', [RC_VAT_OUT]: 'Utgående moms omvänd skattskyldighet, 25 %' };
const ensure = async (tx: Tx, companyId: number, lines: { account: number }[]) => { for (const l of lines) if (NAMES[l.account]) await tx`INSERT INTO accounts (company_id, number, name) VALUES (${companyId}, ${l.account}, ${NAMES[l.account]}) ON CONFLICT DO NOTHING`; };
const bankOf = (input: Record<string, unknown>) => { const b = int(input, 'bank_account', 'Bankkonto'); if (b < 1900 || b > 1999) throw new ValidationError('Välj ett bankkonto (19xx)'); return b; };
const amt = (input: Record<string, unknown>, k: string, label: string, required = true) => { const s = str(input, k); if (!s) { if (required) throw new ValidationError(`Ange ${label}`); return 0; } const a = parseAmount(s); if (a == null || a < 0 || (required && a === 0)) throw new ValidationError(`Ogiltigt belopp: ${label}`); return a; };
const past = (input: Record<string, unknown>, k: string, label: string) => { const d = date(input, k, label); if (d > today()) throw new ValidationError('Datum framåt i tiden'); return d; };
const gradeOf = async (db: Tx | typeof sql, companyId: number, id: number) => { const [g] = await db<{ id: number; name: string }[]>`SELECT id, name FROM rc_grades WHERE id = ${id} AND company_id = ${companyId}`; if (!g) throw new NotFoundError('Sorten'); return g; };

export async function overview(companyId: number) {
  const [grades, purchases, sales, totals] = await Promise.all([
    sql<{ id: number; name: string }[]>`SELECT id, name FROM rc_grades WHERE company_id = ${companyId} ORDER BY name`,
    sql<{ id: number; grade_id: number; seller: string; seller_kind: 'company' | 'private'; id_number: string | null; kg: number; price_per_kg: number; net: number; vat: number; payment: string; day: string }[]>`
      SELECT id, grade_id, seller, seller_kind, id_number, kg::float8 AS kg, price_per_kg::float8 AS price_per_kg, net::float8 AS net, vat::float8 AS vat, payment, to_char(day,'YYYY-MM-DD') AS day
      FROM rc_purchases WHERE company_id = ${companyId} ORDER BY (seller_kind = 'private' AND id_number IS NULL) DESC, day DESC, id DESC LIMIT 100`,
    sql<{ id: number; grade_id: number; buyer: string; kg: number; net: number; day: string }[]>`SELECT id, grade_id, buyer, kg::float8 AS kg, net::float8 AS net, to_char(day,'YYYY-MM-DD') AS day FROM rc_sales WHERE company_id = ${companyId} ORDER BY day DESC, id DESC LIMIT 50`,
    sql<{ grade_id: number; bkg: number; bnet: number; skg: number; snet: number }[]>`SELECT g.id AS grade_id,
      (SELECT coalesce(sum(kg),0)::float8 FROM rc_purchases WHERE grade_id = g.id) AS bkg, (SELECT coalesce(sum(net),0)::float8 FROM rc_purchases WHERE grade_id = g.id) AS bnet,
      (SELECT coalesce(sum(kg),0)::float8 FROM rc_sales WHERE grade_id = g.id) AS skg, (SELECT coalesce(sum(net),0)::float8 FROM rc_sales WHERE grade_id = g.id) AS snet
      FROM rc_grades g WHERE g.company_id = ${companyId}`,
  ]);
  const name = new Map(grades.map((g) => [g.id, g.name]));
  return {
    grades: grades.map((g) => { const x = totals.find((t) => t.grade_id === g.id)!; return { ...g, boughtKg: x.bkg, soldKg: x.skg, soldNet: x.snet, ...margin({ boughtKg: x.bkg, boughtNet: x.bnet, soldKg: x.skg, soldNet: x.snet }) }; }),
    purchases: purchases.map((p) => ({ ...p, grade: name.get(p.grade_id) ?? '', noId: p.seller_kind === 'private' && !p.id_number, id_number: p.id_number ? (p.seller_kind === 'private' ? maskPnr(p.id_number) : p.id_number) : null })),
    sales: sales.map((s) => ({ ...s, grade: name.get(s.grade_id) ?? '' })),
  };
}

export async function addGrade(actor: Actor, input: Record<string, unknown>) {
  const name = str(input, 'name', { required: true, label: 'Sort', max: 100 });
  const r = await sql<{ id: number }[]>`INSERT INTO rc_grades (company_id, name) VALUES (${actor.companyId}, ${name}) ON CONFLICT (company_id, name) DO NOTHING RETURNING id`;
  if (!r.length) throw new ConflictError('Sorten finns redan');
  await auditBy(sql, actor, 'create', 'rc_grade', r[0].id, { name });
  return name;
}

/** Vågsedel: inköp av skrot. Kontant betalning är förbjuden. */
export async function buy(actor: Actor, input: Record<string, unknown>) {
  const gradeId = int(input, 'grade_id', 'Sort'); const seller = str(input, 'seller', { required: true, label: 'Säljare', max: 200 });
  const kind = str(input, 'seller_kind'); if (kind !== 'company' && kind !== 'private') throw new ValidationError('Välj företag eller privatperson');
  const idNumber = str(input, 'id_number', { max: 20 }).replace(/\D/g, '') || null;
  if (idNumber && kind === 'company' && !/^\d{10}$/.test(idNumber)) throw new ValidationError('Organisationsnumret ska ha tio siffror');
  if (idNumber && kind === 'private' && !validPnr(idNumber)) throw new ValidationError('Ange säljarens personnummer med tolv siffror (ÅÅÅÅMMDDNNNN)');
  if (kind === 'company' && !idNumber) throw new ValidationError('Ange säljarens organisationsnummer – omvänd skattskyldighet gäller köp från företag');
  const kg = parseKg(str(input, 'kg')); if (kg == null) throw new ValidationError('Ange vikten i kilo');
  const price = amt(input, 'price_per_kg', 'priset per kilo');
  const payment = str(input, 'payment') as Payment; if (!(payment in PAYMENTS)) throw new ValidationError('Välj betalningssätt');
  if (payment === 'cash') throw new ValidationError('Skrot och metallavfall får inte betalas kontant – betala till konto eller med Swish');
  const d = past(input, 'day', 'Datum'); const bank = bankOf(input);
  return sql.begin(async (tx) => {
    const g = await gradeOf(tx, actor.companyId, gradeId);
    const net = amountOf(kg, price);
    if (net <= 0) throw new ValidationError('Beloppet blir noll');
    const r = purchaseLines(kind, net, bank);
    const [ins] = await tx<{ id: number }[]>`INSERT INTO rc_purchases (company_id, grade_id, seller, seller_kind, id_number, kg, price_per_kg, net, vat, payment, day)
      VALUES (${actor.companyId}, ${gradeId}, ${seller}, ${kind}, ${idNumber}, ${kg}, ${price}, ${net}, ${r.vat}, ${payment}, ${d}) RETURNING id`;
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `Vågsedel ${ins.id}: ${g.name} ${String(kg).replace('.', ',')} kg från ${seller}${kind === 'company' ? ' (omvänd skattskyldighet)' : ''}`, lines: fromSigned(r.lines), sourceType: 'rc_purchase', sourceId: ins.id });
    await tx`UPDATE rc_purchases SET voucher_id = ${v.id} WHERE id = ${ins.id}`;
    await auditBy(tx, actor, 'buy', 'rc_purchase', ins.id, { kg, net, kind });
    return { net, vat: r.vat, noId: kind === 'private' && !idNumber };
  });
}

export async function setIdentity(actor: Actor, id: number, input: Record<string, unknown>) {
  const idNumber = str(input, 'id_number', { required: true, label: 'Personnummer', max: 20 }).replace(/\D/g, '');
  if (!validPnr(idNumber)) throw new ValidationError('Ange säljarens personnummer med tolv siffror (ÅÅÅÅMMDDNNNN)');
  const r = await sql`UPDATE rc_purchases SET id_number = ${idNumber} WHERE id = ${id} AND company_id = ${actor.companyId} AND seller_kind = 'private' AND id_number IS NULL`;
  if (!r.count) throw new ConflictError('Säljarens identitet är redan registrerad');
  await auditBy(sql, actor, 'identity', 'rc_purchase', id, {});
}

export async function sell(actor: Actor, input: Record<string, unknown>) {
  const gradeId = int(input, 'grade_id', 'Sort'); const buyer = str(input, 'buyer', { required: true, label: 'Köpare', max: 200 });
  const orgnr = str(input, 'buyer_orgnr', { required: true, label: 'Köparens organisationsnummer', max: 20 }).replace(/\D/g, '');
  if (!/^\d{10}$/.test(orgnr)) throw new ValidationError('Omvänd skattskyldighet kräver köparens organisationsnummer (tio siffror)');
  const kg = parseKg(str(input, 'kg')); if (kg == null) throw new ValidationError('Ange vikten i kilo');
  const net = amt(input, 'net', 'beloppet'); const d = past(input, 'day', 'Fakturadatum');
  return sql.begin(async (tx) => {
    const g = await gradeOf(tx, actor.companyId, gradeId);
    await tx`SELECT pg_advisory_xact_lock(hashtext(${'rc_stock:' + actor.companyId + ':' + gradeId}))`;
    const [s] = await tx<{ stock: number }[]>`SELECT ((SELECT coalesce(sum(kg),0) FROM rc_purchases WHERE grade_id = ${gradeId}) - (SELECT coalesce(sum(kg),0) FROM rc_sales WHERE grade_id = ${gradeId}))::float8 AS stock`;
    if (kg > s.stock + 1e-9) throw new ValidationError(`Det finns bara ${String(Math.round(s.stock * 100) / 100).replace('.', ',')} kg ${g.name} i lager`);
    const lines = saleLines(net);
    const [ins] = await tx<{ id: number }[]>`INSERT INTO rc_sales (company_id, grade_id, buyer, buyer_orgnr, kg, net, day) VALUES (${actor.companyId}, ${gradeId}, ${buyer}, ${orgnr}, ${kg}, ${net}, ${d}) RETURNING id`;
    await ensure(tx, actor.companyId, lines);
    const v = await createVoucher(tx, { actor, date: d, description: `Försäljning ${g.name} ${String(kg).replace('.', ',')} kg till ${buyer} (omvänd skattskyldighet)`, lines: fromSigned(lines), sourceType: 'rc_sale', sourceId: ins.id });
    await tx`UPDATE rc_sales SET voucher_id = ${v.id} WHERE id = ${ins.id}`;
    await auditBy(tx, actor, 'sell', 'rc_sale', ins.id, { kg, net });
    return net;
  });
}

/** Att göra: inköp från privatpersoner utan registrerad identitet */
export async function todoCount(companyId: number) {
  const [r] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM rc_purchases WHERE company_id = ${companyId} AND seller_kind = 'private' AND id_number IS NULL`;
  return r.n;
}
