import 'server-only';
import { sql } from '@/lib/db';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors';
import { auditBy } from '@/lib/server/audit';
import { createVoucher } from '@/lib/server/ledger';
import { fromSigned } from '@/lib/ledger-lines';
import { parseAmount } from '@/lib/money';
import { ACCOUNTS, commission, gross, missingPasses, reconcile, shiftLines, split } from '@/lib/taxi';
import { addExtraToRun } from './pay-extras';
import { date, int, optInt, str } from './input';
import type { Actor } from './actor';

const monthOk = (m: string) => /^\d{4}-(0[1-9]|1[0-2])$/.test(m);
type Vehicle = { id: number; regno: string; taxameter_id: string; central: string; commission_pct: number; active: boolean };
type Shift = { id: number; vehicle_id: number; employee_id: number | null; driver: string | null; pass_no: number; driven_on: string; cash: number; card: number; invoiced: number; km: number; voucher_id: number | null };

export async function overview(companyId: number, month: string) {
  if (!monthOk(month)) throw new ValidationError('Ogiltig månad');
  const [allVehicles, shifts, allPasses, reports, emps, runs, paid] = await Promise.all([
    sql<Vehicle[]>`SELECT id, regno, taxameter_id, central, commission_pct::float8 AS commission_pct, active FROM taxi_vehicles WHERE company_id = ${companyId} ORDER BY regno`,
    sql<Shift[]>`SELECT s.id, s.vehicle_id, s.employee_id, e.first_name || ' ' || e.last_name AS driver, s.pass_no, to_char(s.driven_on,'YYYY-MM-DD') AS driven_on, s.cash::float8 AS cash, s.card::float8 AS card,
        s.invoiced::float8 AS invoiced, s.km, s.voucher_id FROM taxi_shifts s LEFT JOIN employees e ON e.id = s.employee_id
      WHERE s.company_id = ${companyId} AND to_char(s.driven_on,'YYYY-MM') = ${month} ORDER BY s.driven_on, s.pass_no`,
    sql<{ vehicle_id: number; pass_no: number }[]>`SELECT vehicle_id, pass_no FROM taxi_shifts WHERE company_id = ${companyId}`,
    sql<{ vehicle_id: number; reported_total: number }[]>`SELECT vehicle_id, reported_total::float8 AS reported_total FROM taxi_central_reports WHERE company_id = ${companyId} AND period = ${month}`,
    sql<{ id: number; name: string }[]>`SELECT id, first_name || ' ' || last_name AS name FROM employees WHERE company_id = ${companyId} AND active ORDER BY last_name, first_name`,
    sql<{ id: number; period: string }[]>`SELECT id, period FROM payroll_runs WHERE company_id = ${companyId} AND status = 'draft' ORDER BY period DESC`,
    sql<{ employee_id: number; s: number }[]>`SELECT employee_id, sum(amount)::float8 AS s FROM pay_extra_payouts WHERE company_id = ${companyId} AND kind = 'taxi' AND ref LIKE ${'%:' + month} GROUP BY employee_id`,
  ]);
  const vehicles = allVehicles.filter((v) => v.active);
  const vs = vehicles.map((v) => {
    const mine = shifts.filter((s) => s.vehicle_id === v.id);
    const g = mine.reduce((s, x) => s + gross(x), 0);
    const rep = reports.find((r) => r.vehicle_id === v.id);
    return { ...v, shifts: mine.length, gross: g, ...split(g), cash: mine.reduce((s, x) => s + x.cash, 0), card: mine.reduce((s, x) => s + x.card, 0), invoiced: mine.reduce((s, x) => s + x.invoiced, 0),
      missing: missingPasses(allPasses.filter((p) => p.vehicle_id === v.id).map((p) => p.pass_no)), reported: rep?.reported_total ?? null, rec: reconcile(g, rep?.reported_total ?? null) };
  });
  // Provision per förare: procent (bilens sats) av körintäkten exkl. moms
  const drivers = new Map<number, { employee_id: number; name: string; net: number; commission: number }>();
  for (const s of shifts) {
    if (!s.employee_id) continue;
    const v = allVehicles.find((x) => x.id === s.vehicle_id);
    if (!v) continue;
    const net = split(gross(s)).net;
    const d = drivers.get(s.employee_id) ?? { employee_id: s.employee_id, name: s.driver ?? '', net: 0, commission: 0 };
    d.net += net; d.commission += commission(net, v.commission_pct); drivers.set(s.employee_id, d);
  }
  const ds = [...drivers.values()].map((d) => { const already = paid.find((p) => p.employee_id === d.employee_id)?.s ?? 0; return { ...d, paid: already, toAdd: Math.max(0, d.commission - already) }; });
  return { vehicles: vs, shifts: [...shifts], drivers: ds, employees: [...emps], runs: [...runs], attention: vs.filter((v) => v.missing.length || (v.shifts && !v.rec.ok)).length };
}

export async function addVehicle(actor: Actor, input: Record<string, unknown>) {
  const regno = str(input, 'regno', { required: true, label: 'Registreringsnummer', max: 10 }).toUpperCase().replace(/\s/g, '');
  if (!/^[A-Z]{3}\d{2}[A-Z\d]$/.test(regno)) throw new ValidationError('Ogiltigt registreringsnummer (t.ex. ABC123 eller ABC12D)');
  const taxameter = str(input, 'taxameter_id', { required: true, label: 'Taxameter', max: 50 });
  const central = str(input, 'central', { required: true, label: 'Redovisningscentral', max: 100 });
  const pct = Number(String(input.commission_pct ?? '37').replace(',', '.'));
  if (!Number.isFinite(pct) || pct < 0 || pct > 100) throw new ValidationError('Ogiltig provisionssats');
  const [r] = await sql<{ id: number }[]>`INSERT INTO taxi_vehicles (company_id, regno, taxameter_id, central, commission_pct) VALUES (${actor.companyId}, ${regno}, ${taxameter}, ${central}, ${pct})
    ON CONFLICT (company_id, regno) DO NOTHING RETURNING id`;
  if (!r) throw new ConflictError('Bilen finns redan');
  await auditBy(sql, actor, 'create', 'taxi_vehicle', r.id, { regno });
}

/** Körpass från taxametern: bokförs direkt (kontant, kort och fakturerat mot intäkt 6 % moms) */
export async function addShift(actor: Actor, input: Record<string, unknown>) {
  const vehicleId = int(input, 'vehicle_id', 'Bil');
  const employeeId = optInt(input, 'employee_id', 'Förare') || null;
  const passNo = int(input, 'pass_no', 'Körpassnummer');
  if (passNo <= 0) throw new ValidationError('Ange körpassnumret från taxametern');
  const on = date(input, 'driven_on', 'Datum');
  const amt = (k: string) => { const v = parseAmount(str(input, k) || '0'); if (v == null || v < 0) throw new ValidationError('Ogiltigt belopp'); return v; };
  const s = { cash: amt('cash'), card: amt('card'), invoiced: amt('invoiced') };
  if (!gross(s)) throw new ValidationError('Ange körpassets intäkter');
  const km = optInt(input, 'km', 'Kilometer') ?? 0;
  if (km < 0 || km > 5000) throw new ValidationError('Ogiltigt antal kilometer');
  return sql.begin(async (tx) => {
    const [v] = await tx<{ regno: string }[]>`SELECT regno FROM taxi_vehicles WHERE id = ${vehicleId} AND company_id = ${actor.companyId}`;
    if (!v) throw new NotFoundError('Bilen');
    if (employeeId) { const [e] = await tx`SELECT 1 FROM employees WHERE id = ${employeeId} AND company_id = ${actor.companyId}`; if (!e) throw new NotFoundError('Föraren'); }
    const [row] = await tx<{ id: number }[]>`INSERT INTO taxi_shifts (company_id, vehicle_id, employee_id, pass_no, driven_on, cash, card, invoiced, km)
      VALUES (${actor.companyId}, ${vehicleId}, ${employeeId}, ${passNo}, ${on}, ${s.cash}, ${s.card}, ${s.invoiced}, ${km}) ON CONFLICT (vehicle_id, pass_no) DO NOTHING RETURNING id`;
    if (!row) throw new ConflictError(`Körpass ${passNo} finns redan för ${v.regno}`);
    for (const [n, name] of [[ACCOUNTS.cash, 'Kassa'], [ACCOUNTS.card, 'Fordringar för kontokort och kuponger'], [ACCOUNTS.invoiced, 'Kundfordringar'], [ACCOUNTS.income, 'Försäljning tjänster 6 % (persontransport)'], [ACCOUNTS.vat, 'Utgående moms 6 %']] as const)
      await tx`INSERT INTO accounts (company_id, number, name) VALUES (${actor.companyId}, ${n}, ${name}) ON CONFLICT DO NOTHING`;
    const voucher = await createVoucher(tx, { actor, date: on, description: `Taxi ${v.regno} körpass ${passNo}`, lines: fromSigned(shiftLines(s)), sourceType: 'taxi_shift', sourceId: row.id });
    await tx`UPDATE taxi_shifts SET voucher_id = ${voucher.id} WHERE id = ${row.id}`;
    await auditBy(tx, actor, 'create', 'taxi_shift', row.id, { passNo, ...s });
    return { gross: gross(s), ...split(gross(s)) };
  });
}

export async function saveReport(actor: Actor, vehicleId: number, month: string, input: Record<string, unknown>) {
  if (!monthOk(month)) throw new ValidationError('Ogiltig månad');
  const total = parseAmount(str(input, 'reported_total'));
  if (total == null || total < 0) throw new ValidationError('Ange redovisningscentralens totalbelopp inkl. moms');
  const [v] = await sql`SELECT 1 FROM taxi_vehicles WHERE id = ${vehicleId} AND company_id = ${actor.companyId}`;
  if (!v) throw new NotFoundError('Bilen');
  await sql`INSERT INTO taxi_central_reports (company_id, vehicle_id, period, reported_total) VALUES (${actor.companyId}, ${vehicleId}, ${month}, ${total})
    ON CONFLICT (company_id, vehicle_id, period) DO UPDATE SET reported_total = EXCLUDED.reported_total`;
  await auditBy(sql, actor, 'central_report', 'taxi_vehicle', vehicleId, { month, total });
}

export async function commissionToRun(actor: Actor, employeeId: number, month: string, input: Record<string, unknown>) {
  const runId = int(input, 'run_id', 'Lönekörning');
  const o = await overview(actor.companyId, month);
  const d = o.drivers.find((x) => x.employee_id === employeeId);
  if (!d) throw new NotFoundError('Föraren');
  if (d.toAdd <= 0) throw new ConflictError('Provisionen är redan lagd på lönen');
  const added = await addExtraToRun(actor.companyId, { kind: 'taxi', ref: `${employeeId}:${month}`, employeeId, runId, cap: d.commission,
    item: { type: 'salary', description: `Provision taxi ${month}`, amount: d.toAdd } });
  await auditBy(sql, actor, 'taxi_commission', 'payroll_run', runId, { employee_id: employeeId, month });
  return added;
}

/** Att göra: bilar med saknade körpassnummer */
export async function todoCount(companyId: number) {
  const rows = await sql<{ vehicle_id: number; pass_no: number }[]>`SELECT s.vehicle_id, s.pass_no FROM taxi_shifts s JOIN taxi_vehicles v ON v.id = s.vehicle_id WHERE s.company_id = ${companyId} AND v.active`;
  const by = new Map<number, number[]>();
  for (const r of rows) by.set(r.vehicle_id, [...(by.get(r.vehicle_id) ?? []), r.pass_no]);
  return [...by.values()].filter((p) => missingPasses(p).length).length;
}
