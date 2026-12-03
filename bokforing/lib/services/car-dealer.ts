import 'server-only';
import { sql, type Tx } from '@/lib/db';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors';
import { auditBy } from '@/lib/server/audit';
import { createVoucher } from '@/lib/server/ledger';
import { fromSigned } from '@/lib/ledger-lines';
import { parseAmount } from '@/lib/money';
import { today } from '@/lib/format';
import { bool, date, int, optInt, str } from './input';
import type { Actor } from './actor';
import { ACCOUNTS, LONG_STOCK_DAYS, SCHEME_LABELS, daysInStock, profit, purchaseLines, saleLines, stockAccount, type Scheme } from '@/lib/car-dealer';

const NAMES: Record<number, string> = { [ACCOUNTS.stockVmb]: 'Lager bilar (VMB)', [ACCOUNTS.stockVat]: 'Lager bilar (momsbilar)', [ACCOUNTS.cogs]: 'Inköp av sålda bilar', [ACCOUNTS.repairs]: 'Reparation och iordningställande av lagerbilar',
  [ACCOUNTS.vmbBase]: 'Beskattningsunderlag vinstmarginalbeskattning', [ACCOUNTS.vmbOther]: 'Försäljning VMB-bilar, inköpsdel', [ACCOUNTS.sales]: 'Försäljning bilar, 25 % moms', [ACCOUNTS.outVat]: 'Utgående moms 25 %', [ACCOUNTS.inVat]: 'Ingående moms' };
const ensure = async (tx: Tx, companyId: number, lines: { account: number }[]) => { for (const l of lines) if (NAMES[l.account]) await tx`INSERT INTO accounts (company_id, number, name) VALUES (${companyId}, ${l.account}, ${NAMES[l.account]}) ON CONFLICT DO NOTHING`; };
const bankOf = (input: Record<string, unknown>) => { const b = int(input, 'bank_account', 'Bankkonto'); if (b < 1900 || b > 1999) throw new ValidationError('Välj ett bankkonto (19xx)'); return b; };
const money = (input: Record<string, unknown>, k: string, label: string, min = 1) => { const v = parseAmount(str(input, k)); if (v == null || v < min) throw new ValidationError(`Ange ${label}`); return v; };

type Car = { id: number; regno: string; model: string; scheme: Scheme; trade_in: boolean; bought_on: string; purchase: number; purchase_vat: number; voucher_id: number | null; sold_on: string | null; buyer: string | null; price: number | null; sale_vat: number | null; sale_voucher_id: number | null };

export async function overview(companyId: number) {
  const [cars, costs] = await Promise.all([
    sql<Car[]>`SELECT id, regno, model, scheme, trade_in, to_char(bought_on,'YYYY-MM-DD') AS bought_on, purchase::float8 AS purchase, purchase_vat::float8 AS purchase_vat, voucher_id,
      to_char(sold_on,'YYYY-MM-DD') AS sold_on, buyer, price::float8 AS price, sale_vat::float8 AS sale_vat, sale_voucher_id FROM dealer_cars WHERE company_id = ${companyId} ORDER BY sold_on DESC NULLS FIRST, bought_on`,
    sql<{ id: number; car_id: number; description: string; net: number; vat: number; spent_on: string; voucher_id: number | null }[]>`
      SELECT id, car_id, description, net::float8 AS net, vat::float8 AS vat, to_char(spent_on,'YYYY-MM-DD') AS spent_on, voucher_id FROM dealer_car_costs WHERE company_id = ${companyId} ORDER BY spent_on`,
  ]);
  const t = today();
  const rows = cars.map((c) => {
    const mine = costs.filter((x) => x.car_id === c.id), costSum = mine.reduce((s, x) => s + x.net, 0);
    const days = daysInStock(c.bought_on, c.sold_on ?? t);
    return { ...c, label: SCHEME_LABELS[c.scheme], costs: mine, costSum, days, long: !c.sold_on && days > LONG_STOCK_DAYS,
      profit: c.sold_on && c.price != null ? profit({ price: c.price, saleVat: c.sale_vat ?? 0, purchase: c.purchase, costs: costSum }) : null };
  });
  const stock = rows.filter((r) => !r.sold_on);
  return { cars: rows, stockValue: stock.reduce((s, r) => s + r.purchase, 0), stockCount: stock.length, longCount: stock.filter((r) => r.long).length };
}

export async function buyCar(actor: Actor, input: Record<string, unknown>) {
  const regno = str(input, 'regno', { required: true, label: 'Registreringsnummer', max: 10 }).toUpperCase().replace(/\s/g, '');
  if (!/^[A-Z0-9]{2,8}$/.test(regno)) throw new ValidationError('Ogiltigt registreringsnummer');
  const model = str(input, 'model', { required: true, label: 'Modell', max: 100 });
  const scheme = str(input, 'scheme') as Scheme;
  if (!['vmb', 'vat'].includes(scheme)) throw new ValidationError('Välj VMB-bil eller momsbil');
  const bought = date(input, 'bought_on', 'Inköpt');
  const purchase = money(input, 'purchase', 'inköpspriset');
  const pv = scheme === 'vat' ? (str(input, 'purchase_vat') ? money(input, 'purchase_vat', 'momsen', 0) : Math.round(purchase * 25 / 100)) : 0;
  if (pv > purchase) throw new ValidationError('Momsen kan inte vara större än priset');
  const bank = bankOf(input);
  return sql.begin(async (tx) => {
    const [dup] = await tx`SELECT 1 FROM dealer_cars WHERE company_id = ${actor.companyId} AND regno = ${regno} AND sold_on IS NULL`;
    if (dup) throw new ConflictError('Bilen finns redan i lager');
    const lines = purchaseLines({ scheme, purchase, purchaseVat: pv, bank });
    await ensure(tx, actor.companyId, lines);
    const [row] = await tx<{ id: number }[]>`INSERT INTO dealer_cars (company_id, regno, model, scheme, trade_in, bought_on, purchase, purchase_vat) VALUES (${actor.companyId}, ${regno}, ${model}, ${scheme}, ${bool(input, 'trade_in')}, ${bought}, ${purchase}, ${pv}) RETURNING id`;
    const v = await createVoucher(tx, { actor, date: bought, description: `Inköp ${SCHEME_LABELS[scheme].toLowerCase()} ${regno} ${model}`, lines: fromSigned(lines), sourceType: 'dealer_car', sourceId: row.id });
    await tx`UPDATE dealer_cars SET voucher_id = ${v.id} WHERE id = ${row.id}`;
    await auditBy(tx, actor, 'buy', 'dealer_car', row.id, { scheme, purchase });
    return { scheme, vat: pv };
  });
}

export async function addCost(actor: Actor, carId: number, input: Record<string, unknown>) {
  const description = str(input, 'description', { required: true, label: 'Kostnad', max: 200 });
  const net = money(input, 'net', 'kostnaden utan moms'), vat = str(input, 'vat') ? money(input, 'vat', 'momsen', 0) : 0;
  if (vat > net) throw new ValidationError('Momsen kan inte vara större än kostnaden');
  const spent = date(input, 'spent_on', 'Datum');
  const bank = bankOf(input);
  await sql.begin(async (tx) => {
    const [c] = await tx<{ regno: string; sold_on: string | null }[]>`SELECT regno, sold_on FROM dealer_cars WHERE id = ${carId} AND company_id = ${actor.companyId} FOR UPDATE`;
    if (!c) throw new NotFoundError('Bilen');
    if (c.sold_on) throw new ConflictError('Bilen är redan såld');
    const lines = [{ account: ACCOUNTS.repairs, amount: net }, ...(vat ? [{ account: ACCOUNTS.inVat, amount: vat }] : []), { account: bank, amount: -(net + vat) }];
    await ensure(tx, actor.companyId, lines);
    const [row] = await tx<{ id: number }[]>`INSERT INTO dealer_car_costs (company_id, car_id, description, net, vat, spent_on) VALUES (${actor.companyId}, ${carId}, ${description}, ${net}, ${vat}, ${spent}) RETURNING id`;
    const v = await createVoucher(tx, { actor, date: spent, description: `${description} ${c.regno}`, lines: fromSigned(lines), sourceType: 'dealer_car_cost', sourceId: row.id });
    await tx`UPDATE dealer_car_costs SET voucher_id = ${v.id} WHERE id = ${row.id}`;
    await auditBy(tx, actor, 'cost', 'dealer_car', carId, { net, vat });
  });
}

export async function sellCar(actor: Actor, carId: number, input: Record<string, unknown>) {
  const buyer = str(input, 'buyer', { required: true, label: 'Köpare', max: 200 });
  const price = money(input, 'price', 'försäljningspriset');
  const sold = date(input, 'sold_on', 'Såld');
  const bank = bankOf(input);
  return sql.begin(async (tx) => {
    const [c] = await tx<Car[]>`SELECT id, regno, model, scheme, to_char(bought_on,'YYYY-MM-DD') AS bought_on, purchase::float8 AS purchase, sold_on FROM dealer_cars WHERE id = ${carId} AND company_id = ${actor.companyId} FOR UPDATE`;
    if (!c) throw new NotFoundError('Bilen');
    if (c.sold_on) throw new ConflictError('Bilen är redan såld');
    if (sold < c.bought_on) throw new ValidationError('Försäljningen kan inte vara före inköpet');
    const r = saleLines({ scheme: c.scheme, price, purchase: c.purchase, bank });
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: sold, description: `Försäljning ${SCHEME_LABELS[c.scheme].toLowerCase()} ${c.regno} ${c.model} till ${buyer}`, lines: fromSigned(r.lines), sourceType: 'dealer_car', sourceId: carId });
    await tx`UPDATE dealer_cars SET sold_on = ${sold}, buyer = ${buyer}, price = ${price}, sale_vat = ${r.vat}, sale_voucher_id = ${v.id} WHERE id = ${carId}`;
    const [{ costs }] = await tx<{ costs: number }[]>`SELECT COALESCE(sum(net), 0)::float8 AS costs FROM dealer_car_costs WHERE car_id = ${carId}`;
    await auditBy(tx, actor, 'sell', 'dealer_car', carId, { price, vat: r.vat });
    return { vat: r.vat, margin: r.margin, profit: profit({ price, saleVat: r.vat, purchase: c.purchase, costs }), stockAccount: stockAccount(c.scheme) };
  });
}

/** Att göra: bilar som stått i lager längre än 90 dagar */
export async function todoCount(companyId: number) {
  const [{ n }] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM dealer_cars WHERE company_id = ${companyId} AND sold_on IS NULL AND bought_on < ${today()}::date - ${LONG_STOCK_DAYS}::int`;
  return n;
}
