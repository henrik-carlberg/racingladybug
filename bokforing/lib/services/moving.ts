import 'server-only';
import { sql, type Tx } from '@/lib/db';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors';
import { auditBy } from '@/lib/server/audit';
import { createVoucher } from '@/lib/server/ledger';
import { fromSigned } from '@/lib/ledger-lines';
import { parseAmount } from '@/lib/money';
import { addDays, today } from '@/lib/format';
import { maskPnr, normPnr, validPnr } from '@/lib/cleaning';
import { parseHours } from '@/lib/architect';
import { date, int, optInt, str } from './input';
import type { Actor } from './actor';
import { lockBuyer, reductionUsed, rutRemaining } from './reduction-usage';
import { ACCOUNTS, LATE_DAYS, invoiceLines, paidLines, reserveLines, rutOf, settleLines, storageLines } from '@/lib/moving';

const NAMES: Record<number, string> = { [ACCOUNTS.moving]: 'Flyttjänster, 25 % moms', [ACCOUNTS.storage]: 'Magasinering, 25 % moms', [ACCOUNTS.material]: 'Försäljning packmaterial, 25 % moms',
  [ACCOUNTS.rut]: 'Fordran Skatteverket ROT/RUT', [ACCOUNTS.vat25]: 'Utgående moms 25 %', [ACCOUNTS.receivable]: 'Kundfordringar', [ACCOUNTS.damage]: 'Flyttskador', [ACCOUNTS.provision]: 'Avsättning för flyttskador' };
const ensure = async (tx: Tx, companyId: number, lines: { account: number }[]) => { for (const l of lines) if (NAMES[l.account]) await tx`INSERT INTO accounts (company_id, number, name) VALUES (${companyId}, ${l.account}, ${NAMES[l.account]}) ON CONFLICT DO NOTHING`; };
const bankOf = (input: Record<string, unknown>) => { const b = int(input, 'bank_account', 'Bankkonto'); if (b < 1900 || b > 1999) throw new ValidationError('Välj ett bankkonto (19xx)'); return b; };
const amt = (input: Record<string, unknown>, k: string, label: string, required = true) => { const s = str(input, k); if (!s) { if (required) throw new ValidationError(`Ange ${label}`); return 0; } const a = parseAmount(s); if (a == null || a < 0 || (required && a === 0)) throw new ValidationError(`Ogiltigt belopp: ${label}`); return a; };
const past = (input: Record<string, unknown>, k: string, label: string) => { const d = date(input, k, label); if (d > today()) throw new ValidationError('Datum framåt i tiden'); return d; };

type Job = { id: number; customer: string; kind: 'private' | 'business'; pnr: string | null; pricing: 'fixed' | 'hourly'; hours: number; rate: number; labour: number; material: number; travel: number; move_date: string; invoiced_on: string | null; net: number | null; vat: number | null; rut: number };
const J = sql`id, customer, kind, pnr, pricing, hours::float8 AS hours, rate::float8 AS rate, labour::float8 AS labour, material::float8 AS material, travel::float8 AS travel, to_char(move_date,'YYYY-MM-DD') AS move_date,
  to_char(invoiced_on,'YYYY-MM-DD') AS invoiced_on, net::float8 AS net, vat::float8 AS vat, rut::float8 AS rut`;
type Inv = { id: number; storage_id: number; period: string; gross: number; vat: number; invoiced_on: string; due_on: string; paid_on: string | null };
const I = sql`id, storage_id, period, gross::float8 AS gross, vat::float8 AS vat, to_char(invoiced_on,'YYYY-MM-DD') AS invoiced_on, to_char(due_on,'YYYY-MM-DD') AS due_on, to_char(paid_on,'YYYY-MM-DD') AS paid_on`;
type Damage = { id: number; job_id: number | null; description: string; day: string; reserve: number; settled_on: string | null; paid: number | null; insurance: number | null };
const D = sql`id, job_id, description, to_char(day,'YYYY-MM-DD') AS day, reserve::float8 AS reserve, to_char(settled_on,'YYYY-MM-DD') AS settled_on, paid::float8 AS paid, insurance::float8 AS insurance`;

export async function overview(companyId: number) {
  const t = today();
  const [jobs, storage, invoices, damages] = await Promise.all([
    sql<Job[]>`SELECT ${J} FROM mv_jobs WHERE company_id = ${companyId} AND (invoiced_on IS NULL OR invoiced_on >= ${addDays(t, -90)}) ORDER BY (invoiced_on IS NULL) DESC, move_date DESC, id DESC LIMIT 100`,
    sql<{ id: number; customer: string; unit: string; monthly: number; start_on: string; end_on: string | null }[]>`SELECT id, customer, unit, monthly::float8 AS monthly, to_char(start_on,'YYYY-MM-DD') AS start_on, to_char(end_on,'YYYY-MM-DD') AS end_on
      FROM mv_storage WHERE company_id = ${companyId} ORDER BY customer, id`,
    sql<Inv[]>`SELECT ${I} FROM mv_storage_invoices WHERE company_id = ${companyId} AND (paid_on IS NULL OR invoiced_on >= ${addDays(t, -120)}) ORDER BY period DESC, id DESC LIMIT 200`,
    sql<Damage[]>`SELECT ${D} FROM mv_damages WHERE company_id = ${companyId} AND (settled_on IS NULL OR settled_on >= ${addDays(t, -180)}) ORDER BY (settled_on IS NULL) DESC, day DESC`,
  ]);
  const cust = new Map(storage.map((s) => [s.id, s.customer]));
  return {
    jobs: jobs.map((j) => ({ ...j, pnr: j.pnr ? maskPnr(j.pnr) : null })), storage,
    invoices: invoices.map((i) => ({ ...i, customer: cust.get(i.storage_id) ?? '', overdue: !i.paid_on && i.due_on < t })),
    damages, period: t.slice(0, 7),
  };
}

export async function createJob(actor: Actor, input: Record<string, unknown>) {
  const customer = str(input, 'customer', { required: true, label: 'Kund', max: 200 }); const kind = str(input, 'kind');
  if (kind !== 'private' && kind !== 'business') throw new ValidationError('Välj kundtyp');
  let pnr: string | null = null;
  if (kind === 'private') { pnr = normPnr(str(input, 'pnr', { required: true, label: 'Personnummer (för RUT)', max: 15 })); if (!validPnr(pnr)) throw new ValidationError('Ange köparens personnummer med tolv siffror (ÅÅÅÅMMDDNNNN)'); }
  const pricing = str(input, 'pricing');
  if (pricing !== 'fixed' && pricing !== 'hourly') throw new ValidationError('Välj fast pris eller löpande räkning');
  let hours = 0, rate = 0, labour: number;
  if (pricing === 'hourly') {
    const h = parseHours(str(input, 'hours')); if (h == null || h > 500) throw new ValidationError('Ange antal arbetstimmar (mantimmar)');
    hours = h; rate = amt(input, 'rate', 'timpriset exklusive moms'); labour = Math.round(hours * rate);
  } else labour = amt(input, 'fixed', 'det fasta priset för arbetet exklusive moms');
  const material = amt(input, 'material', 'packmaterial', false), travel = amt(input, 'travel', 'resekostnad', false);
  const moveDate = date(input, 'move_date', 'Flyttdag');
  const [r] = await sql<{ id: number }[]>`INSERT INTO mv_jobs (company_id, customer, kind, pnr, pricing, hours, rate, labour, material, travel, move_date)
    VALUES (${actor.companyId}, ${customer}, ${kind}, ${pnr}, ${pricing}, ${hours}, ${rate}, ${labour}, ${material}, ${travel}, ${moveDate}) RETURNING id`;
  await auditBy(sql, actor, 'create', 'mv_job', r.id, { kind, pricing, labour });
  return r.id;
}

export async function invoiceJob(actor: Actor, id: number, input: Record<string, unknown>) {
  const d = past(input, 'date', 'Fakturadatum');
  return sql.begin(async (tx) => {
    const [j] = await tx<Job[]>`SELECT ${J} FROM mv_jobs WHERE id = ${id} AND company_id = ${actor.companyId} FOR UPDATE`;
    if (!j) throw new NotFoundError('Flyttuppdraget');
    if (j.invoiced_on) throw new ConflictError('Uppdraget är redan fakturerat');
    if (d < j.move_date) throw new ValidationError('Fakturadatum före flyttdagen');
    let rut = 0;
    if (j.kind === 'private' && j.pnr) {
      await lockBuyer(tx, actor.companyId, j.pnr);
      rut = rutOf(j.labour, rutRemaining(await reductionUsed(tx, actor.companyId, j.pnr, d.slice(0, 4))));
    }
    const r = invoiceLines({ labour: j.labour, material: j.material, travel: j.travel, rut });
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `Flytt ${id}: ${j.customer}`, lines: fromSigned(r.lines), sourceType: 'mv_job', sourceId: id });
    await tx`UPDATE mv_jobs SET invoiced_on = ${d}, net = ${r.net}, vat = ${r.vat}, rut = ${rut}, voucher_id = ${v.id} WHERE id = ${id}`;
    await auditBy(tx, actor, 'invoice', 'mv_job', id, { net: r.net, rut });
    return { gross: r.gross, rut, toPay: r.gross - rut };
  });
}

export async function addStorage(actor: Actor, input: Record<string, unknown>) {
  const customer = str(input, 'customer', { required: true, label: 'Kund', max: 200 }); const unit = str(input, 'unit', { max: 50 });
  const monthly = amt(input, 'monthly', 'månadshyran inklusive moms'); const start = date(input, 'start_on', 'Startdatum');
  const [r] = await sql<{ id: number }[]>`INSERT INTO mv_storage (company_id, customer, unit, monthly, start_on) VALUES (${actor.companyId}, ${customer}, ${unit}, ${monthly}, ${start}) RETURNING id`;
  await auditBy(sql, actor, 'create', 'mv_storage', r.id, { monthly });
  return r.id;
}

export async function endStorage(actor: Actor, id: number, input: Record<string, unknown>) {
  const d = date(input, 'end_on', 'Slutdatum');
  const r = await sql`UPDATE mv_storage SET end_on = ${d} WHERE id = ${id} AND company_id = ${actor.companyId} AND end_on IS NULL AND start_on <= ${d}`;
  if (!r.count) throw new ConflictError('Magasineringen är redan avslutad eller slutdatumet är före start');
  await auditBy(sql, actor, 'end', 'mv_storage', id, { end: d });
}

/** Fakturera månadens magasinering för alla aktiva förråd */
export async function invoiceStorage(actor: Actor, input: Record<string, unknown>) {
  const period = str(input, 'period', { required: true, label: 'Månad' });
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) throw new ValidationError('Månad måste anges som ÅÅÅÅ-MM');
  const d = past(input, 'date', 'Fakturadatum');
  if (period > d.slice(0, 7)) throw new ValidationError('Månaden har inte börjat');
  return sql.begin(async (tx) => {
    await tx`SELECT pg_advisory_xact_lock(hashtext(${'mv_storage:' + actor.companyId + ':' + period}))`;
    const due = await tx<{ id: number; customer: string; monthly: number }[]>`SELECT id, customer, monthly::float8 AS monthly FROM mv_storage s WHERE company_id = ${actor.companyId}
      AND to_char(start_on,'YYYY-MM') <= ${period} AND (end_on IS NULL OR to_char(end_on,'YYYY-MM') >= ${period})
      AND NOT EXISTS (SELECT 1 FROM mv_storage_invoices i WHERE i.storage_id = s.id AND i.period = ${period}) ORDER BY id`;
    if (!due.length) throw new ConflictError('Inga förråd att fakturera för månaden');
    let sum = 0;
    for (const s of due) {
      const r = storageLines(s.monthly);
      const [ins] = await tx<{ id: number }[]>`INSERT INTO mv_storage_invoices (company_id, storage_id, period, gross, vat, invoiced_on, due_on) VALUES (${actor.companyId}, ${s.id}, ${period}, ${s.monthly}, ${r.vat}, ${d}, ${addDays(d, LATE_DAYS)}) RETURNING id`;
      await ensure(tx, actor.companyId, r.lines);
      const v = await createVoucher(tx, { actor, date: d, description: `Magasinering ${period}: ${s.customer}`, lines: fromSigned(r.lines), sourceType: 'mv_storage', sourceId: ins.id });
      await tx`UPDATE mv_storage_invoices SET voucher_id = ${v.id} WHERE id = ${ins.id}`;
      sum += s.monthly;
    }
    await auditBy(tx, actor, 'invoice', 'mv_storage_period', null, { period, count: due.length, sum });
    return { count: due.length, sum };
  });
}

export async function storagePaid(actor: Actor, id: number, input: Record<string, unknown>) {
  const d = past(input, 'date', 'Betaldatum'); const bank = bankOf(input);
  return sql.begin(async (tx) => {
    const [i] = await tx<Inv[]>`SELECT ${I} FROM mv_storage_invoices WHERE id = ${id} AND company_id = ${actor.companyId} FOR UPDATE`;
    if (!i) throw new NotFoundError('Fakturan');
    if (i.paid_on) throw new ConflictError('Fakturan är redan betald');
    if (d < i.invoiced_on) throw new ValidationError('Betaldatum före fakturadatum');
    const lines = paidLines(i.gross, bank);
    await ensure(tx, actor.companyId, lines);
    await createVoucher(tx, { actor, date: d, description: `Betald magasinering ${i.period}`, lines: fromSigned(lines), sourceType: 'mv_storage_paid', sourceId: id });
    await tx`UPDATE mv_storage_invoices SET paid_on = ${d} WHERE id = ${id}`;
    await auditBy(tx, actor, 'paid', 'mv_storage_invoice', id, {});
    return i.gross;
  });
}

export async function reserveDamage(actor: Actor, input: Record<string, unknown>) {
  const description = str(input, 'description', { required: true, label: 'Beskrivning av skadan', max: 300 });
  const reserve = amt(input, 'reserve', 'beräknad ersättning'); const d = past(input, 'day', 'Datum'); const jobId = optInt(input, 'job_id');
  return sql.begin(async (tx) => {
    if (jobId != null) { const [j] = await tx`SELECT 1 FROM mv_jobs WHERE id = ${jobId} AND company_id = ${actor.companyId}`; if (!j) throw new NotFoundError('Flyttuppdraget'); }
    const [r] = await tx<{ id: number }[]>`INSERT INTO mv_damages (company_id, job_id, description, day, reserve) VALUES (${actor.companyId}, ${jobId}, ${description}, ${d}, ${reserve}) RETURNING id`;
    const lines = reserveLines(reserve);
    await ensure(tx, actor.companyId, lines);
    const v = await createVoucher(tx, { actor, date: d, description: `Avsättning flyttskada: ${description}`, lines: fromSigned(lines), sourceType: 'mv_damage', sourceId: r.id });
    await tx`UPDATE mv_damages SET voucher_id = ${v.id} WHERE id = ${r.id}`;
    await auditBy(tx, actor, 'reserve', 'mv_damage', r.id, { reserve });
    return reserve;
  });
}

export async function settleDamage(actor: Actor, id: number, input: Record<string, unknown>) {
  const paid = amt(input, 'paid', 'ersättningen till kunden', false), insurance = amt(input, 'insurance', 'ersättningen från försäkringen', false);
  const d = past(input, 'date', 'Datum'); const bank = bankOf(input);
  return sql.begin(async (tx) => {
    const [x] = await tx<Damage[]>`SELECT ${D} FROM mv_damages WHERE id = ${id} AND company_id = ${actor.companyId} FOR UPDATE`;
    if (!x) throw new NotFoundError('Skadan');
    if (x.settled_on) throw new ConflictError('Skadan är redan reglerad');
    if (d < x.day) throw new ValidationError('Datum före avsättningen');
    const lines = settleLines({ reserve: x.reserve, paid, insurance, bank });
    await ensure(tx, actor.companyId, lines);
    await createVoucher(tx, { actor, date: d, description: `Reglering flyttskada: ${x.description}`, lines: fromSigned(lines), sourceType: 'mv_damage_settle', sourceId: id });
    await tx`UPDATE mv_damages SET settled_on = ${d}, paid = ${paid}, insurance = ${insurance} WHERE id = ${id}`;
    await auditBy(tx, actor, 'settle', 'mv_damage', id, { paid, insurance });
    return paid - insurance - x.reserve;
  });
}

/** Att göra: magasineringsfakturor förbi förfallodagen */
export async function todoCount(companyId: number) {
  const [r] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM mv_storage_invoices WHERE company_id = ${companyId} AND paid_on IS NULL AND due_on < ${today()}`;
  return r.n;
}
