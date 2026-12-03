import 'server-only';
import { sql } from '@/lib/db';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors';
import { auditBy } from '@/lib/server/audit';
import { createVoucher } from '@/lib/server/ledger';
import { fromSigned } from '@/lib/ledger-lines';
import { parseAmount } from '@/lib/money';
import { today } from '@/lib/format';
import { ACCOUNTS, settleTrip, tripLines } from '@/lib/travel-vmb';
import { bool, date, str } from './input';
import type { Actor } from './actor';

type Pkg = { id: number; name: string; customer: string; departs_on: string; returns_on: string; price: number; voucher_id: number | null };
type Cost = { id: number; package_id: number; supplier: string; description: string; amount: number; outside_eu: boolean };

export async function overview(companyId: number) {
  const [pkgs, costs] = await Promise.all([
    sql<Pkg[]>`SELECT id, name, customer, to_char(departs_on,'YYYY-MM-DD') AS departs_on, to_char(returns_on,'YYYY-MM-DD') AS returns_on, price::float8 AS price, voucher_id
      FROM travel_packages WHERE company_id = ${companyId} ORDER BY departs_on DESC, id DESC`,
    sql<Cost[]>`SELECT id, package_id, supplier, description, amount::float8 AS amount, outside_eu FROM travel_costs WHERE company_id = ${companyId} ORDER BY id`,
  ]);
  const t = today();
  const rows = pkgs.map((p) => {
    const mine = costs.filter((c) => c.package_id === p.id);
    const s = settleTrip({ price: p.price, costs: mine.map((c) => ({ amount: c.amount, outsideEu: c.outside_eu })) });
    return { ...p, costs: mine, s, pending: !p.voucher_id && p.departs_on <= t };
  });
  const booked = rows.filter((r) => r.voucher_id);
  return { rows, totals: { base: booked.reduce((s, r) => s + r.s.base, 0), vat: booked.reduce((s, r) => s + r.s.vat, 0), exempt: booked.reduce((s, r) => s + r.s.exempt, 0) } };
}

export async function addPackage(actor: Actor, input: Record<string, unknown>) {
  const name = str(input, 'name', { required: true, label: 'Resa', max: 200 });
  const dep = date(input, 'departs_on', 'Avresa'), ret = date(input, 'returns_on', 'Hemresa');
  if (ret < dep) throw new ValidationError('Hemresan är före avresan');
  const price = parseAmount(str(input, 'price'));
  if (price == null || price <= 0) throw new ValidationError('Ange resans pris inklusive moms');
  const [r] = await sql<{ id: number }[]>`INSERT INTO travel_packages (company_id, name, customer, departs_on, returns_on, price)
    VALUES (${actor.companyId}, ${name}, ${str(input, 'customer', { max: 200 })}, ${dep}, ${ret}, ${price}) RETURNING id`;
  await auditBy(sql, actor, 'create', 'travel_package', r.id, { price });
}

export async function addCost(actor: Actor, packageId: number, input: Record<string, unknown>) {
  const supplier = str(input, 'supplier', { required: true, label: 'Leverantör', max: 200 });
  const amount = parseAmount(str(input, 'amount'));
  if (amount == null || amount <= 0) throw new ValidationError('Ange kostnaden inklusive moms');
  await sql.begin(async (tx) => {
    const [p] = await tx<{ voucher_id: number | null }[]>`SELECT voucher_id FROM travel_packages WHERE id = ${packageId} AND company_id = ${actor.companyId} FOR UPDATE`;
    if (!p) throw new NotFoundError('Resan');
    if (p.voucher_id) throw new ConflictError('Resan är redan bokförd – rätta med en ny verifikation');
    await tx`INSERT INTO travel_costs (company_id, package_id, supplier, description, amount, outside_eu)
      VALUES (${actor.companyId}, ${packageId}, ${supplier}, ${str(input, 'description', { max: 200 })}, ${amount}, ${bool(input, 'outside_eu')})`;
  });
  await auditBy(sql, actor, 'cost', 'travel_package', packageId, { amount });
}

/** Bokför resan: marginalen avgör momsen; ingående moms på resetjänsterna får inte dras av */
export async function book(actor: Actor, packageId: number, input: Record<string, unknown>) {
  const d = date(input, 'date', 'Datum');
  return sql.begin(async (tx) => {
    const [p] = await tx<{ name: string; price: number; voucher_id: number | null }[]>`SELECT name, price::float8 AS price, voucher_id FROM travel_packages WHERE id = ${packageId} AND company_id = ${actor.companyId} FOR UPDATE`;
    if (!p) throw new NotFoundError('Resan');
    if (p.voucher_id) throw new ConflictError('Resan är redan bokförd');
    const costs = await tx<{ amount: number; outside_eu: boolean }[]>`SELECT amount::float8 AS amount, outside_eu FROM travel_costs WHERE package_id = ${packageId}`;
    if (!costs.length) throw new ValidationError('Lägg in resans köpta resetjänster först');
    const s = settleTrip({ price: p.price, costs: costs.map((c) => ({ amount: c.amount, outsideEu: c.outside_eu })) });
    for (const [n, name] of [[ACCOUNTS.base, 'Försäljning resetjänster, beskattningsunderlag VMB'], [ACCOUNTS.other, 'Försäljning resetjänster, kostnadsdel och undantagen marginal'], [ACCOUNTS.vat, 'Utgående moms VMB 25 %']] as const)
      await tx`INSERT INTO accounts (company_id, number, name) VALUES (${actor.companyId}, ${n}, ${name}) ON CONFLICT DO NOTHING`;
    const v = await createVoucher(tx, { actor, date: d, description: `Resa: ${p.name} – vinstmarginalbeskattning`, lines: fromSigned(tripLines(s, p.price)), sourceType: 'travel_package', sourceId: packageId });
    await tx`UPDATE travel_packages SET voucher_id = ${v.id} WHERE id = ${packageId}`;
    await auditBy(tx, actor, 'book', 'travel_package', packageId, { margin: s.margin, vat: s.vat });
    return s;
  });
}

/** Att göra: resor som har gått men inte bokförts */
export async function todoCount(companyId: number) {
  const [{ n }] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM travel_packages WHERE company_id = ${companyId} AND voucher_id IS NULL AND departs_on <= ${today()}::date`;
  return n;
}
