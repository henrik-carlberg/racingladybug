import 'server-only';
import { sql, type Tx } from '@/lib/db';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors';
import { auditBy } from '@/lib/server/audit';
import { createVoucher } from '@/lib/server/ledger';
import { fromSigned } from '@/lib/ledger-lines';
import { parseAmount } from '@/lib/money';
import { addDays, today } from '@/lib/format';
import { parseHours } from '@/lib/architect';
import { date, int, str } from './input';
import type { Actor } from './actor';
import { ACCOUNTS, INVOICE_DAYS, costLines, indexed, overDriveLimit, parseIndex, tripLines } from '@/lib/bus';

const NAMES: Record<number, string> = { [ACCOUNTS.charter]: 'Beställningstrafik, 6 % moms', [ACCOUNTS.contract]: 'Avtalstrafik, 6 % moms', [ACCOUNTS.fuel]: 'Drivmedel bussar', [ACCOUNTS.maintenance]: 'Underhåll bussar',
  [ACCOUNTS.vat6]: 'Utgående moms 6 %', [ACCOUNTS.inVat]: 'Ingående moms', [ACCOUNTS.receivable]: 'Kundfordringar' };
const ensure = async (tx: Tx, companyId: number, lines: { account: number }[]) => { for (const l of lines) if (NAMES[l.account]) await tx`INSERT INTO accounts (company_id, number, name) VALUES (${companyId}, ${l.account}, ${NAMES[l.account]}) ON CONFLICT DO NOTHING`; };
const bankOf = (input: Record<string, unknown>) => { const b = int(input, 'bank_account', 'Bankkonto'); if (b < 1900 || b > 1999) throw new ValidationError('Välj ett bankkonto (19xx)'); return b; };
const amt = (input: Record<string, unknown>, k: string, label: string, required = true) => { const s = str(input, k); if (!s) { if (required) throw new ValidationError(`Ange ${label}`); return 0; } const a = parseAmount(s); if (a == null || a < 0 || (required && a === 0)) throw new ValidationError(`Ogiltigt belopp: ${label}`); return a; };
const past = (input: Record<string, unknown>, k: string, label: string) => { const d = date(input, k, label); if (d > today()) throw new ValidationError('Datum framåt i tiden'); return d; };
const vehicleOf = async (db: Tx | typeof sql, companyId: number, id: number) => { const [v] = await db<{ id: number; reg: string }[]>`SELECT id, reg FROM bus_vehicles WHERE id = ${id} AND company_id = ${companyId}`; if (!v) throw new NotFoundError('Bussen'); return v; };

type Trip = { id: number; vehicle_id: number; customer: string; day: string; km: number; driver_hours: number; net: number; vat: number | null; invoiced_on: string | null };
const T = sql`id, vehicle_id, customer, to_char(day,'YYYY-MM-DD') AS day, km, driver_hours::float8 AS driver_hours, net::float8 AS net, vat::float8 AS vat, to_char(invoiced_on,'YYYY-MM-DD') AS invoiced_on`;

export async function overview(companyId: number) {
  const t = today(), year = t.slice(0, 4), late = addDays(t, -INVOICE_DAYS);
  const [vehicles, trips, contracts, invoices, result] = await Promise.all([
    sql<{ id: number; reg: string; name: string }[]>`SELECT id, reg, name FROM bus_vehicles WHERE company_id = ${companyId} ORDER BY reg`,
    sql<Trip[]>`SELECT ${T} FROM bus_trips WHERE company_id = ${companyId} AND (invoiced_on IS NULL OR invoiced_on >= ${addDays(t, -60)}) ORDER BY (invoiced_on IS NULL) DESC, day DESC, id DESC LIMIT 100`,
    sql<{ id: number; customer: string; base: number; base_index: number }[]>`SELECT id, customer, base::float8 AS base, base_index::float8 AS base_index FROM bus_contracts WHERE company_id = ${companyId} ORDER BY customer`,
    sql<{ id: number; contract_id: number; period: string; index_value: number; net: number; vat: number }[]>`SELECT id, contract_id, period, index_value::float8 AS index_value, net::float8 AS net, vat::float8 AS vat
      FROM bus_contract_invoices WHERE company_id = ${companyId} ORDER BY period DESC, id DESC LIMIT 60`,
    sql<{ vehicle_id: number; revenue: number; fuel: number; maintenance: number; km: number }[]>`SELECT v.id AS vehicle_id,
      (SELECT coalesce(sum(net),0)::float8 FROM bus_trips WHERE vehicle_id = v.id AND invoiced_on IS NOT NULL AND to_char(day,'YYYY') = ${year}) AS revenue,
      (SELECT coalesce(sum(km),0)::float8 FROM bus_trips WHERE vehicle_id = v.id AND to_char(day,'YYYY') = ${year}) AS km,
      (SELECT coalesce(sum(net),0)::float8 FROM bus_costs WHERE vehicle_id = v.id AND kind = 'fuel' AND to_char(day,'YYYY') = ${year}) AS fuel,
      (SELECT coalesce(sum(net),0)::float8 FROM bus_costs WHERE vehicle_id = v.id AND kind = 'maintenance' AND to_char(day,'YYYY') = ${year}) AS maintenance
      FROM bus_vehicles v WHERE v.company_id = ${companyId}`,
  ]);
  const reg = new Map(vehicles.map((v) => [v.id, v.reg]));
  return {
    vehicles: vehicles.map((v) => { const r = result.find((x) => x.vehicle_id === v.id); return { ...v, ...(r ?? { revenue: 0, fuel: 0, maintenance: 0, km: 0 }), result: r ? r.revenue - r.fuel - r.maintenance : 0 }; }),
    trips: trips.map((x) => ({ ...x, reg: reg.get(x.vehicle_id) ?? '', overHours: overDriveLimit(x.driver_hours), late: !x.invoiced_on && x.day < late })),
    contracts: contracts.map((c) => ({ ...c, invoices: invoices.filter((i) => i.contract_id === c.id) })), year, period: t.slice(0, 7),
  };
}

export async function addVehicle(actor: Actor, input: Record<string, unknown>) {
  const reg = str(input, 'reg', { required: true, label: 'Registreringsnummer', max: 10 }).toUpperCase().replace(/\s/g, ''); const name = str(input, 'name', { max: 100 });
  if (!/^[A-Z0-9]{2,8}$/.test(reg)) throw new ValidationError('Ogiltigt registreringsnummer');
  const r = await sql<{ id: number }[]>`INSERT INTO bus_vehicles (company_id, reg, name) VALUES (${actor.companyId}, ${reg}, ${name}) ON CONFLICT (company_id, reg) DO NOTHING RETURNING id`;
  if (!r.length) throw new ConflictError('Bussen finns redan');
  await auditBy(sql, actor, 'create', 'bus_vehicle', r[0].id, { reg });
  return reg;
}

export async function addTrip(actor: Actor, input: Record<string, unknown>) {
  const vehicleId = int(input, 'vehicle_id', 'Buss'); const customer = str(input, 'customer', { required: true, label: 'Beställare', max: 200 });
  const d = past(input, 'day', 'Resdag'); const km = int(input, 'km', 'Kilometer');
  if (km < 0 || km > 5000) throw new ValidationError('Ange kilometer (0–5 000)');
  const h = parseHours(str(input, 'driver_hours')); if (h == null || h > 24) throw new ValidationError('Ange förarens arbetstimmar (högst 24)');
  const net = amt(input, 'net', 'priset exklusive moms');
  await vehicleOf(sql, actor.companyId, vehicleId);
  const [r] = await sql<{ id: number }[]>`INSERT INTO bus_trips (company_id, vehicle_id, customer, day, km, driver_hours, net) VALUES (${actor.companyId}, ${vehicleId}, ${customer}, ${d}, ${km}, ${h}, ${net}) RETURNING id`;
  await auditBy(sql, actor, 'create', 'bus_trip', r.id, { km, hours: h, net });
  return { id: r.id, over: overDriveLimit(h) };
}

export async function invoiceTrip(actor: Actor, id: number, input: Record<string, unknown>) {
  const d = past(input, 'date', 'Fakturadatum');
  return sql.begin(async (tx) => {
    const [x] = await tx<Trip[]>`SELECT ${T} FROM bus_trips WHERE id = ${id} AND company_id = ${actor.companyId} FOR UPDATE`;
    if (!x) throw new NotFoundError('Resan');
    if (x.invoiced_on) throw new ConflictError('Resan är redan fakturerad');
    if (d < x.day) throw new ValidationError('Fakturadatum före resdagen');
    const r = tripLines(x.net);
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `Beställningsresa ${x.day}: ${x.customer}`, lines: fromSigned(r.lines), sourceType: 'bus_trip', sourceId: id });
    await tx`UPDATE bus_trips SET invoiced_on = ${d}, vat = ${r.vat}, voucher_id = ${v.id} WHERE id = ${id}`;
    await auditBy(tx, actor, 'invoice', 'bus_trip', id, { net: x.net });
    return r.gross;
  });
}

export async function addContract(actor: Actor, input: Record<string, unknown>) {
  const customer = str(input, 'customer', { required: true, label: 'Kund', max: 200 }); const base = amt(input, 'base', 'månadsbeloppet exklusive moms');
  const bi = parseIndex(str(input, 'base_index')); if (bi == null) throw new ValidationError('Ange basindex (t.ex. 345,67)');
  const [r] = await sql<{ id: number }[]>`INSERT INTO bus_contracts (company_id, customer, base, base_index) VALUES (${actor.companyId}, ${customer}, ${base}, ${bi}) RETURNING id`;
  await auditBy(sql, actor, 'create', 'bus_contract', r.id, { base, baseIndex: bi });
  return r.id;
}

export async function invoiceContract(actor: Actor, id: number, input: Record<string, unknown>) {
  const period = str(input, 'period', { required: true, label: 'Månad' });
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) throw new ValidationError('Månad måste anges som ÅÅÅÅ-MM');
  const idx = parseIndex(str(input, 'index_value')); if (idx == null) throw new ValidationError('Ange aktuellt index');
  const d = past(input, 'date', 'Fakturadatum');
  if (period > d.slice(0, 7)) throw new ValidationError('Månaden har inte börjat');
  return sql.begin(async (tx) => {
    const [c] = await tx<{ id: number; customer: string; base: number; base_index: number }[]>`SELECT id, customer, base::float8 AS base, base_index::float8 AS base_index FROM bus_contracts WHERE id = ${id} AND company_id = ${actor.companyId} FOR UPDATE`;
    if (!c) throw new NotFoundError('Avtalet');
    const net = indexed(c.base, c.base_index, idx);
    const r = tripLines(net, ACCOUNTS.contract);
    const ins = await tx<{ id: number }[]>`INSERT INTO bus_contract_invoices (company_id, contract_id, period, index_value, net, vat) VALUES (${actor.companyId}, ${id}, ${period}, ${idx}, ${net}, ${r.vat})
      ON CONFLICT (contract_id, period) DO NOTHING RETURNING id`;
    if (!ins.length) throw new ConflictError('Månaden är redan fakturerad');
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `Avtalstrafik ${period}: ${c.customer} (index ${String(idx).replace('.', ',')})`, lines: fromSigned(r.lines), sourceType: 'bus_contract', sourceId: ins[0].id });
    await tx`UPDATE bus_contract_invoices SET voucher_id = ${v.id} WHERE id = ${ins[0].id}`;
    await auditBy(tx, actor, 'invoice', 'bus_contract', id, { period, index: idx, net });
    return net;
  });
}

export async function addCost(actor: Actor, input: Record<string, unknown>) {
  const vehicleId = int(input, 'vehicle_id', 'Buss'); const kind = str(input, 'kind');
  if (kind !== 'fuel' && kind !== 'maintenance') throw new ValidationError('Välj drivmedel eller underhåll');
  const gross = amt(input, 'gross', 'beloppet inklusive moms'); const d = past(input, 'day', 'Datum'); const bank = bankOf(input);
  return sql.begin(async (tx) => {
    const v0 = await vehicleOf(tx, actor.companyId, vehicleId);
    const r = costLines(gross, kind, bank);
    const [ins] = await tx<{ id: number }[]>`INSERT INTO bus_costs (company_id, vehicle_id, day, kind, gross, net, vat) VALUES (${actor.companyId}, ${vehicleId}, ${d}, ${kind}, ${gross}, ${gross - r.vat}, ${r.vat}) RETURNING id`;
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `${kind === 'fuel' ? 'Drivmedel' : 'Underhåll'} ${v0.reg}`, lines: fromSigned(r.lines), sourceType: 'bus_cost', sourceId: ins.id });
    await tx`UPDATE bus_costs SET voucher_id = ${v.id} WHERE id = ${ins.id}`;
    await auditBy(tx, actor, 'cost', 'bus_vehicle', vehicleId, { kind, gross });
    return gross - r.vat;
  });
}

/** Att göra: resor som inte fakturerats inom 14 dagar */
export async function todoCount(companyId: number) {
  const [r] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM bus_trips WHERE company_id = ${companyId} AND invoiced_on IS NULL AND day < ${addDays(today(), -INVOICE_DAYS)}`;
  return r.n;
}
