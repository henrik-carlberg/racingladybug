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
import { parseKg } from '@/lib/recycling';
import { ACCOUNTS, COVER_DAYS, SUPPLIERS, type Supplier, costPerRoasted, coverDays, lossPct, purchaseLines, saleLines } from '@/lib/coffee';

const NAMES: Record<number, string> = { [ACCOUNTS.euGoods]: 'Inköp av varor från annat EU-land, 12 %', [ACCOUNTS.seGoods]: 'Inköp råkaffe', [ACCOUNTS.rcOut12]: 'Utgående moms omvänd skattskyldighet 12 %',
  [ACCOUNTS.rcIn]: 'Beräknad ingående moms på förvärv från utlandet', [ACCOUNTS.inVat]: 'Ingående moms', [ACCOUNTS.sales]: 'Försäljning rostat kaffe, 12 % moms', [ACCOUNTS.vat12]: 'Utgående moms 12 %', [ACCOUNTS.receivable]: 'Kundfordringar' };
const ensure = async (tx: Tx, companyId: number, lines: { account: number }[]) => { for (const l of lines) if (NAMES[l.account]) await tx`INSERT INTO accounts (company_id, number, name) VALUES (${companyId}, ${l.account}, ${NAMES[l.account]}) ON CONFLICT DO NOTHING`; };
const bankOf = (input: Record<string, unknown>) => { const b = int(input, 'bank_account', 'Bankkonto'); if (b < 1900 || b > 1999) throw new ValidationError('Välj ett bankkonto (19xx)'); return b; };
const amt = (input: Record<string, unknown>, k: string, label: string, required = true) => { const s = str(input, k); if (!s) { if (required) throw new ValidationError(`Ange ${label}`); return 0; } const a = parseAmount(s); if (a == null || a < 0 || (required && a === 0)) throw new ValidationError(`Ogiltigt belopp: ${label}`); return a; };
const past = (input: Record<string, unknown>, k: string, label: string) => { const d = date(input, k, label); if (d > today()) throw new ValidationError('Datum framåt i tiden'); return d; };
const kgOf = (input: Record<string, unknown>, k: string, label: string) => { const v = parseKg(str(input, k)); if (v == null) throw new ValidationError(`Ange ${label} i kilo`); return v; };
const kgs = (n: number) => String(Math.round(n * 100) / 100).replace('.', ',');
const lock = (tx: Tx, companyId: number) => tx`SELECT pg_advisory_xact_lock(hashtext(${'coffee:' + companyId}))`;

async function stock(db: Tx | typeof sql, companyId: number) {
  const [s] = await db<{ bought: number; cost: number; roasted_in: number; roasted_out: number; sold: number }[]>`SELECT
    (SELECT coalesce(sum(kg),0) FROM cr_lots WHERE company_id = ${companyId})::float8 AS bought,
    (SELECT coalesce(sum(net),0) FROM cr_lots WHERE company_id = ${companyId})::float8 AS cost,
    (SELECT coalesce(sum(green_kg),0) FROM cr_roasts WHERE company_id = ${companyId})::float8 AS roasted_in,
    (SELECT coalesce(sum(roasted_kg),0) FROM cr_roasts WHERE company_id = ${companyId})::float8 AS roasted_out,
    (SELECT coalesce(sum(kg),0) FROM cr_sales WHERE company_id = ${companyId})::float8 AS sold`;
  const r = (n: number) => Math.round(n * 100) / 100;
  return { green: r(s.bought - s.roasted_in), roasted: r(s.roasted_out - s.sold), perRoasted: costPerRoasted(s.cost, s.bought, s.roasted_out, s.roasted_in) };
}
const used30 = async (db: Tx | typeof sql, companyId: number) => { const [u] = await db<{ kg: number }[]>`SELECT coalesce(sum(green_kg),0)::float8 AS kg FROM cr_roasts WHERE company_id = ${companyId} AND day > ${addDays(today(), -30)} AND day <= ${today()}`; return u.kg; };

export async function overview(companyId: number) {
  const [lots, roasts, sales, st, u] = await Promise.all([
    sql<{ id: number; supplier: string; kind: Supplier; origin: string; kg: number; net: number; vat: number; day: string }[]>`SELECT id, supplier, kind, origin, kg::float8 AS kg, net::float8 AS net, vat::float8 AS vat, to_char(day,'YYYY-MM-DD') AS day FROM cr_lots WHERE company_id = ${companyId} ORDER BY day DESC, id DESC LIMIT 30`,
    sql<{ id: number; day: string; profile: string; green_kg: number; roasted_kg: number }[]>`SELECT id, to_char(day,'YYYY-MM-DD') AS day, profile, green_kg::float8 AS green_kg, roasted_kg::float8 AS roasted_kg FROM cr_roasts WHERE company_id = ${companyId} ORDER BY day DESC, id DESC LIMIT 30`,
    sql<{ id: number; buyer: string; kg: number; net: number; day: string }[]>`SELECT id, buyer, kg::float8 AS kg, net::float8 AS net, to_char(day,'YYYY-MM-DD') AS day FROM cr_sales WHERE company_id = ${companyId} ORDER BY day DESC, id DESC LIMIT 30`,
    stock(sql, companyId), used30(sql, companyId),
  ]);
  const cover = coverDays(st.green, u);
  return { lots, sales, stock: st, cover, low: cover != null && cover < COVER_DAYS, roasts: roasts.map((r) => ({ ...r, loss: lossPct(r.green_kg, r.roasted_kg) })) };
}

/** Inköp av råkaffe: EU-förvärv med beräknad moms eller svensk leverantör med ingående moms */
export async function buyLot(actor: Actor, input: Record<string, unknown>) {
  const supplier = str(input, 'supplier', { required: true, label: 'Leverantör', max: 200 }); const origin = str(input, 'origin', { max: 100 });
  const kind = str(input, 'kind') as Supplier; if (!(kind in SUPPLIERS)) throw new ValidationError('Välj typ av leverantör');
  const kg = kgOf(input, 'kg', 'vikten'); const net = amt(input, 'net', 'beloppet exklusive moms'); const d = past(input, 'day', 'Inköpsdatum'); const bank = bankOf(input);
  return sql.begin(async (tx) => {
    const r = purchaseLines(kind, net, bank);
    const [ins] = await tx<{ id: number }[]>`INSERT INTO cr_lots (company_id, supplier, kind, origin, kg, net, vat, day) VALUES (${actor.companyId}, ${supplier}, ${kind}, ${origin}, ${kg}, ${net}, ${r.vat}, ${d}) RETURNING id`;
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `Råkaffe ${kgs(kg)} kg: ${supplier}${kind === 'eu' ? ' (EU-förvärv)' : ''}`, lines: fromSigned(r.lines), sourceType: 'coffee_lot', sourceId: ins.id });
    await tx`UPDATE cr_lots SET voucher_id = ${v.id} WHERE id = ${ins.id}`;
    await auditBy(tx, actor, 'create', 'cr_lot', ins.id, { kg, net, kind });
    return { kg, vat: r.vat };
  });
}

/** Rostning: råkaffe in, rostat kaffe ut – får inte överstiga råkaffelagret */
export async function roast(actor: Actor, input: Record<string, unknown>) {
  const green = kgOf(input, 'green_kg', 'råkaffet'), roasted = kgOf(input, 'roasted_kg', 'det rostade kaffet');
  if (roasted > green) throw new ValidationError('Det rostade kaffet kan inte väga mer än råkaffet');
  const profile = str(input, 'profile', { max: 100 }); const d = past(input, 'day', 'Rostdatum');
  return sql.begin(async (tx) => {
    await lock(tx, actor.companyId);
    const st = await stock(tx, actor.companyId);
    if (green > st.green + 1e-9) throw new ConflictError(`Det finns bara ${kgs(st.green)} kg råkaffe i lager`);
    const [ins] = await tx<{ id: number }[]>`INSERT INTO cr_roasts (company_id, day, profile, green_kg, roasted_kg) VALUES (${actor.companyId}, ${d}, ${profile}, ${green}, ${roasted}) RETURNING id`;
    await auditBy(tx, actor, 'create', 'cr_roast', ins.id, { green, roasted });
    return lossPct(green, roasted);
  });
}

export async function sell(actor: Actor, input: Record<string, unknown>) {
  const buyer = str(input, 'buyer', { required: true, label: 'Köpare', max: 200 }); const kg = kgOf(input, 'kg', 'vikten');
  const net = amt(input, 'net', 'beloppet exklusive moms'); const d = past(input, 'day', 'Fakturadatum');
  return sql.begin(async (tx) => {
    await lock(tx, actor.companyId);
    const st = await stock(tx, actor.companyId);
    if (kg > st.roasted + 1e-9) throw new ConflictError(`Det finns bara ${kgs(st.roasted)} kg rostat kaffe i lager`);
    const r = saleLines(net);
    const [ins] = await tx<{ id: number }[]>`INSERT INTO cr_sales (company_id, buyer, kg, net, day) VALUES (${actor.companyId}, ${buyer}, ${kg}, ${net}, ${d}) RETURNING id`;
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `Rostat kaffe ${kgs(kg)} kg: ${buyer}`, lines: fromSigned(r.lines), sourceType: 'coffee_sale', sourceId: ins.id });
    await tx`UPDATE cr_sales SET voucher_id = ${v.id} WHERE id = ${ins.id}`;
    await auditBy(tx, actor, 'create', 'cr_sale', ins.id, { kg, net });
    return r;
  });
}

/** Att göra: råkaffelagret räcker kortare än två veckor med senaste månadens rostning */
export async function todoCount(companyId: number) {
  const [st, u] = await Promise.all([stock(sql, companyId), used30(sql, companyId)]);
  const c = coverDays(st.green, u); return c != null && c < COVER_DAYS ? 1 : 0;
}
