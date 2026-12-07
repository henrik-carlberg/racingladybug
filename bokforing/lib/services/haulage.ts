import 'server-only';
import { sql, type Tx } from '@/lib/db';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors';
import { auditBy } from '@/lib/server/audit';
import { createVoucher } from '@/lib/server/ledger';
import { fromSigned } from '@/lib/ledger-lines';
import { parseAmount } from '@/lib/money';
import { monthEnd, today } from '@/lib/format';
import { date, int, str } from './input';
import type { Actor } from './actor';
import { ACCOUNTS, type CostKind, costLines, invoiceLines, reserveLines, settleDamageLines, surchargeOf } from '@/lib/haulage';
import { normReg, validReg } from '@/lib/car-workshop';

const NAMES: Record<number, string> = { [ACCOUNTS.freight]: 'Fraktintäkter, 25 % moms', [ACCOUNTS.surcharge]: 'Bränsletillägg, 25 % moms', [ACCOUNTS.tolls]: 'Vidarefakturerade vägavgifter, 25 % moms', [ACCOUNTS.vat]: 'Utgående moms 25 %',
  [ACCOUNTS.receivable]: 'Kundfordringar', [ACCOUNTS.fuel]: 'Drivmedel lastbilar', [ACCOUNTS.maintenance]: 'Underhåll och däck lastbilar', [ACCOUNTS.other]: 'Övriga kostnader lastbilar', [ACCOUNTS.inVat]: 'Debiterad ingående moms',
  [ACCOUNTS.damage]: 'Godsskador', [ACCOUNTS.provision]: 'Avsättning för godsskador' };
const ensure = async (tx: Tx, companyId: number, lines: { account: number }[]) => { for (const l of lines) if (NAMES[l.account]) await tx`INSERT INTO accounts (company_id, number, name) VALUES (${companyId}, ${l.account}, ${NAMES[l.account]}) ON CONFLICT DO NOTHING`; };
const bankOf = (input: Record<string, unknown>) => { const b = int(input, 'bank_account', 'Bankkonto'); if (b < 1900 || b > 1999) throw new ValidationError('Välj ett bankkonto (19xx)'); return b; };
const amt = (input: Record<string, unknown>, k: string, label: string, required = true) => { const s = str(input, k); if (!s) { if (required) throw new ValidationError(`Ange ${label}`); return 0; } const a = parseAmount(s); if (a == null || a < 0 || (required && a === 0)) throw new ValidationError(`Ogiltigt belopp: ${label}`); return a; };
const past = (input: Record<string, unknown>, k: string, label: string) => { const d = date(input, k, label); if (d > today()) throw new ValidationError('Datum framåt i tiden'); return d; };
const isPeriod = (p: string) => /^\d{4}-(0[1-9]|1[0-2])$/.test(p);
const prevPeriod = (t: string) => { const [y, m] = t.split('-').map(Number); return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`; };

type Job = { id: number; truck_id: number; customer: string; driven_on: string; route: string; freight: number; surcharge_pct: number; tolls: number; invoice_id: number | null };
const JOB = sql`id, truck_id, customer, to_char(driven_on,'YYYY-MM-DD') AS driven_on, route, freight::float8 AS freight, surcharge_pct::float8 AS surcharge_pct, tolls::float8 AS tolls, invoice_id`;
type Damage = { id: number; job_id: number; description: string; reserve: number; reserved_on: string; settled_on: string | null; paid: number | null };

export async function overview(companyId: number) {
  const t = today(), year = t.slice(0, 4), prev = prevPeriod(t);
  const [trucks, jobs, costs, damages] = await Promise.all([
    sql<{ id: number; reg_no: string; name: string }[]>`SELECT id, reg_no, name FROM haul_trucks WHERE company_id = ${companyId} ORDER BY reg_no`,
    sql<Job[]>`SELECT ${JOB} FROM haul_jobs WHERE company_id = ${companyId} AND (invoice_id IS NULL OR driven_on >= ${year + '-01-01'}) ORDER BY driven_on DESC, id DESC LIMIT 500`,
    sql<{ truck_id: number; kind: CostKind; gross: number }[]>`SELECT truck_id, kind, gross::float8 AS gross FROM haul_costs WHERE company_id = ${companyId} AND day >= ${year + '-01-01'}`,
    sql<Damage[]>`SELECT id, job_id, description, reserve::float8 AS reserve, to_char(reserved_on,'YYYY-MM-DD') AS reserved_on, to_char(settled_on,'YYYY-MM-DD') AS settled_on, paid::float8 AS paid FROM haul_damages WHERE company_id = ${companyId} ORDER BY (settled_on IS NULL) DESC, reserved_on DESC LIMIT 50`,
  ]);
  const yearJobs = jobs.filter((j) => j.driven_on.slice(0, 4) === year);
  const open = jobs.filter((j) => !j.invoice_id);
  const customers = [...new Set(open.map((j) => j.customer))].map((c) => {
    const rows = open.filter((j) => j.customer === c && j.driven_on.slice(0, 7) <= prev);
    return { customer: c, periods: [...new Set(rows.map((j) => j.driven_on.slice(0, 7)))].sort(), net: rows.reduce((s, j) => s + j.freight + surchargeOf(j.freight, j.surcharge_pct) + j.tolls, 0) };
  }).filter((c) => c.periods.length);
  return {
    trucks: trucks.map((tr) => {
      const revenue = yearJobs.filter((j) => j.truck_id === tr.id).reduce((s, j) => s + j.freight + surchargeOf(j.freight, j.surcharge_pct), 0);
      const cost = costs.filter((c) => c.truck_id === tr.id).reduce((s, c) => s + c.gross - Math.round(c.gross * 20 / 100), 0);
      return { ...tr, revenue, cost, result: revenue - cost };
    }),
    jobs: jobs.slice(0, 100), customers, prev,
    damages: damages.map((d) => ({ ...d, job: jobs.find((j) => j.id === d.job_id) })),
    provision: damages.filter((d) => !d.settled_on).reduce((s, d) => s + d.reserve, 0),
  };
}

export async function addTruck(actor: Actor, input: Record<string, unknown>) {
  const reg = normReg(str(input, 'reg_no', { required: true, label: 'Registreringsnummer', max: 12 }));
  if (!validReg(reg)) throw new ValidationError('Ogiltigt registreringsnummer');
  const name = str(input, 'name', { max: 100 });
  const ins = await sql<{ id: number }[]>`INSERT INTO haul_trucks (company_id, reg_no, name) VALUES (${actor.companyId}, ${reg}, ${name}) ON CONFLICT (company_id, reg_no) DO NOTHING RETURNING id`;
  if (!ins.length) throw new ConflictError('Lastbilen finns redan');
  await auditBy(sql, actor, 'create', 'haul_truck', ins[0].id, {});
}

const truckOf = async (db: Tx | typeof sql, actor: Actor, input: Record<string, unknown>) => {
  const id = int(input, 'truck_id', 'Lastbil');
  const [tr] = await db<{ id: number; reg_no: string }[]>`SELECT id, reg_no FROM haul_trucks WHERE id = ${id} AND company_id = ${actor.companyId}`;
  if (!tr) throw new NotFoundError('Lastbilen');
  return tr;
};

/** Körning – bokförs vid månadsfaktureringen */
export async function addJob(actor: Actor, input: Record<string, unknown>) {
  const customer = str(input, 'customer', { required: true, label: 'Kund', max: 200 }); const route = str(input, 'route', { max: 200 });
  const d = past(input, 'driven_on', 'Datum'); const freight = amt(input, 'freight', 'frakten exklusive moms'); const tolls = amt(input, 'tolls', 'vägavgifterna', false);
  const pctS = str(input, 'surcharge_pct').replace(',', '.'); const pct = pctS ? Number(pctS) : 0;
  if (!Number.isFinite(pct) || pct < 0 || pct > 50) throw new ValidationError('Bränsletillägget ska vara 0–50 %');
  return sql.begin(async (tx) => {
    const tr = await truckOf(tx, actor, input);
    await tx`SELECT pg_advisory_xact_lock(hashtext(${'haul_invoice:' + actor.companyId + ':' + customer}))`;
    const [inv] = await tx<{ id: number }[]>`SELECT id FROM haul_invoices WHERE company_id = ${actor.companyId} AND customer = ${customer} AND period = ${d.slice(0, 7)}`;
    if (inv) throw new ValidationError('Kunden är redan fakturerad för den månaden');
    const [r] = await tx<{ id: number }[]>`INSERT INTO haul_jobs (company_id, truck_id, customer, driven_on, route, freight, surcharge_pct, tolls) VALUES (${actor.companyId}, ${tr.id}, ${customer}, ${d}, ${route}, ${freight}, ${pct}, ${tolls}) RETURNING id`;
    await auditBy(tx, actor, 'create', 'haul_job', r.id, { freight, pct, tolls });
  });
}

/** Månadsfaktura per kund */
export async function invoiceCustomer(actor: Actor, input: Record<string, unknown>) {
  const customer = str(input, 'customer', { required: true, label: 'Kund', max: 200 }); const period = str(input, 'period');
  if (!isPeriod(period)) throw new ValidationError('Ange månad (ÅÅÅÅ-MM)');
  if (period >= today().slice(0, 7)) throw new ValidationError('Månaden är inte slut än');
  return sql.begin(async (tx) => {
    await tx`SELECT pg_advisory_xact_lock(hashtext(${'haul_invoice:' + actor.companyId + ':' + customer}))`;
    const rows = await tx<Job[]>`SELECT ${JOB} FROM haul_jobs WHERE company_id = ${actor.companyId} AND customer = ${customer} AND invoice_id IS NULL AND to_char(driven_on,'YYYY-MM') = ${period} FOR UPDATE`;
    if (!rows.length) throw new ValidationError('Inga ofakturerade körningar den månaden');
    const freight = rows.reduce((s, j) => s + j.freight, 0), surcharge = rows.reduce((s, j) => s + surchargeOf(j.freight, j.surcharge_pct), 0), tolls = rows.reduce((s, j) => s + j.tolls, 0);
    const l = invoiceLines({ freight, surcharge, tolls });
    const ins = await tx<{ id: number }[]>`INSERT INTO haul_invoices (company_id, customer, period, net, vat) VALUES (${actor.companyId}, ${customer}, ${period}, ${l.net}, ${l.vat}) ON CONFLICT (company_id, customer, period) DO NOTHING RETURNING id`;
    if (!ins.length) throw new ConflictError('Kunden är redan fakturerad för månaden');
    await ensure(tx, actor.companyId, l.lines);
    const v = await createVoucher(tx, { actor, date: monthEnd(period), description: `Fraktfaktura ${period}: ${customer}`, lines: fromSigned(l.lines), sourceType: 'haul_invoice', sourceId: ins[0].id });
    await tx`UPDATE haul_invoices SET voucher_id = ${v.id} WHERE id = ${ins[0].id}`;
    await tx`UPDATE haul_jobs SET invoice_id = ${ins[0].id} WHERE id IN ${tx(rows.map((j) => j.id))}`;
    await auditBy(tx, actor, 'invoice', 'haul_invoice', ins[0].id, { net: l.net });
    return l.net + l.vat;
  });
}

export async function addCost(actor: Actor, input: Record<string, unknown>) {
  const kind = str(input, 'kind');
  if (kind !== 'fuel' && kind !== 'maintenance' && kind !== 'other') throw new ValidationError('Välj typ av kostnad');
  const d = past(input, 'day', 'Datum'); const gross = amt(input, 'gross', 'beloppet inklusive moms'); const bank = bankOf(input);
  return sql.begin(async (tx) => {
    const tr = await truckOf(tx, actor, input);
    const [row] = await tx<{ id: number }[]>`INSERT INTO haul_costs (company_id, truck_id, day, kind, gross) VALUES (${actor.companyId}, ${tr.id}, ${d}, ${kind}, ${gross}) RETURNING id`;
    const r = costLines(kind, gross, bank);
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `${kind === 'fuel' ? 'Drivmedel' : kind === 'maintenance' ? 'Underhåll' : 'Kostnad'} lastbil ${tr.reg_no}`, lines: fromSigned(r.lines), sourceType: 'haul_cost', sourceId: row.id });
    await tx`UPDATE haul_costs SET voucher_id = ${v.id} WHERE id = ${row.id}`;
    await auditBy(tx, actor, 'create', 'haul_cost', row.id, { kind, gross });
    return r.vat;
  });
}

/** Godsskada anmäld: avsättning */
export async function reportDamage(actor: Actor, jobId: number, input: Record<string, unknown>) {
  const description = str(input, 'description', { required: true, label: 'Beskrivning', max: 200 }); const reserve = amt(input, 'reserve', 'beräknad ersättning'); const d = past(input, 'date', 'Datum');
  return sql.begin(async (tx) => {
    const [j] = await tx<Job[]>`SELECT ${JOB} FROM haul_jobs WHERE id = ${jobId} AND company_id = ${actor.companyId}`;
    if (!j) throw new NotFoundError('Körningen');
    if (d < j.driven_on) throw new ValidationError('Datum före körningen');
    const [row] = await tx<{ id: number }[]>`INSERT INTO haul_damages (company_id, job_id, description, reserve, reserved_on) VALUES (${actor.companyId}, ${jobId}, ${description}, ${reserve}, ${d}) RETURNING id`;
    const lines = reserveLines(reserve);
    await ensure(tx, actor.companyId, lines);
    const v = await createVoucher(tx, { actor, date: d, description: `Avsättning godsskada: ${description}`, lines: fromSigned(lines), sourceType: 'haul_damage', sourceId: row.id });
    await tx`UPDATE haul_damages SET voucher_id = ${v.id} WHERE id = ${row.id}`;
    await auditBy(tx, actor, 'create', 'haul_damage', row.id, { reserve });
  });
}

export async function settleDamage(actor: Actor, id: number, input: Record<string, unknown>) {
  const paid = amt(input, 'paid', 'utbetald ersättning', false); const d = past(input, 'date', 'Datum'); const bank = bankOf(input);
  return sql.begin(async (tx) => {
    const [dm] = await tx<Damage[]>`SELECT id, job_id, description, reserve::float8 AS reserve, to_char(reserved_on,'YYYY-MM-DD') AS reserved_on, to_char(settled_on,'YYYY-MM-DD') AS settled_on, paid::float8 AS paid
      FROM haul_damages WHERE id = ${id} AND company_id = ${actor.companyId} FOR UPDATE`;
    if (!dm) throw new NotFoundError('Skadan');
    if (dm.settled_on) throw new ConflictError('Skadan är redan reglerad');
    if (d < dm.reserved_on) throw new ValidationError('Datum före anmälan');
    const lines = settleDamageLines({ reserve: dm.reserve, paid, bank });
    await ensure(tx, actor.companyId, lines);
    await createVoucher(tx, { actor, date: d, description: `Reglerad godsskada: ${dm.description}`, lines: fromSigned(lines), sourceType: 'haul_damage_settle', sourceId: id });
    await tx`UPDATE haul_damages SET settled_on = ${d}, paid = ${paid} WHERE id = ${id}`;
    await auditBy(tx, actor, 'settle', 'haul_damage', id, { paid });
    return paid - dm.reserve;
  });
}

/** Att göra: kunder med ofakturerade körningar från tidigare månader */
export async function todoCount(companyId: number) {
  const [r] = await sql<{ n: number }[]>`SELECT count(DISTINCT customer)::int AS n FROM haul_jobs WHERE company_id = ${companyId} AND invoice_id IS NULL AND driven_on < ${today().slice(0, 7) + '-01'}`;
  return r.n;
}
