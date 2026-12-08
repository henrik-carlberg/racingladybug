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
import { maskPnr, normPnr, validPnr } from '@/lib/cleaning';
import { lockBuyer, reductionUsed, rotRemaining } from './reduction-usage';
import { ACCOUNTS, INVOICE_DAYS, KINDS, SURCHARGES, authorized, invoiceLines, labourOf, type Kind } from '@/lib/locksmith';

const NAMES: Record<number, string> = { [ACCOUNTS.callout]: 'Utryckning och låsöppning, 25 % moms', [ACCOUNTS.install]: 'Låsbyte och installation, 25 % moms', [ACCOUNTS.material]: 'Lås och material, 25 % moms',
  [ACCOUNTS.rot]: 'Fordran Skatteverket ROT/RUT', [ACCOUNTS.vat25]: 'Utgående moms 25 %', [ACCOUNTS.receivable]: 'Kundfordringar' };
const ensure = async (tx: Tx, companyId: number, lines: { account: number }[]) => { for (const l of lines) if (NAMES[l.account]) await tx`INSERT INTO accounts (company_id, number, name) VALUES (${companyId}, ${l.account}, ${NAMES[l.account]}) ON CONFLICT DO NOTHING`; };
const amt = (input: Record<string, unknown>, k: string, label: string, required = true) => { const s = str(input, k); if (!s) { if (required) throw new ValidationError(`Ange ${label}`); return 0; } const a = parseAmount(s); if (a == null || a < 0 || (required && a === 0)) throw new ValidationError(`Ogiltigt belopp: ${label}`); return a; };
const past = (input: Record<string, unknown>, k: string, label: string) => { const d = date(input, k, label); if (d > today()) throw new ValidationError('Datum framåt i tiden'); return d; };

type Job = { id: number; customer: string; kind: Kind; pnr: string | null; done_on: string; labour: number; material: number; surcharge: number; invoiced_on: string | null; rot: number };
const J = sql`id, customer, kind, pnr, to_char(done_on,'YYYY-MM-DD') AS done_on, labour::float8 AS labour, material::float8 AS material, surcharge, to_char(invoiced_on,'YYYY-MM-DD') AS invoiced_on, rot::float8 AS rot`;

export async function overview(companyId: number) {
  const t = today();
  const [jobs, systems, keys] = await Promise.all([
    sql<Job[]>`SELECT ${J} FROM ls_jobs WHERE company_id = ${companyId} AND (invoiced_on IS NULL OR invoiced_on >= ${addDays(t, -60)}) ORDER BY (invoiced_on IS NULL) DESC, done_on, id LIMIT 200`,
    sql<{ id: number; name: string; owner: string; signatory: string }[]>`SELECT id, name, owner, signatory FROM ls_systems WHERE company_id = ${companyId} ORDER BY name`,
    sql<{ system_id: number; holder: string; key_no: number; issued_on: string; authorized_by: string }[]>`SELECT system_id, holder, key_no, to_char(issued_on,'YYYY-MM-DD') AS issued_on, authorized_by FROM ls_keys WHERE company_id = ${companyId} ORDER BY system_id, key_no`,
  ]);
  return { jobs: jobs.map((j) => ({ ...j, pnr: j.pnr ? maskPnr(j.pnr) : null, late: !j.invoiced_on && j.done_on < addDays(t, -INVOICE_DAYS) })),
    systems: systems.map((s) => ({ ...s, keys: keys.filter((k) => k.system_id === s.id) })) };
}

export async function createJob(actor: Actor, input: Record<string, unknown>) {
  const customer = str(input, 'customer', { required: true, label: 'Kund', max: 200 });
  const kind = str(input, 'kind') as Kind; if (!(kind in KINDS)) throw new ValidationError('Välj typ av arbete');
  const pnr = normPnr(str(input, 'pnr', { max: 20 })) || null; if (pnr && !validPnr(pnr)) throw new ValidationError('Ange personnumret med tolv siffror (ÅÅÅÅMMDDNNNN)');
  const hours = Number(str(input, 'hours').replace(',', '.')); if (!Number.isFinite(hours) || hours < 0 || hours > 24) throw new ValidationError('Ange antal timmar (0–24)');
  const rate = amt(input, 'rate', 'timpriset exklusive moms', false);
  const surcharge = int(input, 'surcharge', 'Tillägg'); if (!(String(surcharge) in SURCHARGES)) throw new ValidationError('Välj tillägg');
  const material = amt(input, 'material', 'material', false); const d = past(input, 'done_on', 'Utfört');
  const labour = labourOf(Math.round(hours * 4) / 4, rate, surcharge);
  if (labour + material <= 0) throw new ValidationError('Ange arbete eller material');
  const [r] = await sql<{ id: number }[]>`INSERT INTO ls_jobs (company_id, customer, kind, pnr, done_on, labour, material, surcharge) VALUES (${actor.companyId}, ${customer}, ${kind}, ${pnr}, ${d}, ${labour}, ${material}, ${surcharge}) RETURNING id`;
  await auditBy(sql, actor, 'create', 'ls_job', r.id, { kind, labour, material });
  return { id: r.id, labour };
}

export async function invoice(actor: Actor, id: number, input: Record<string, unknown>) {
  const d = past(input, 'date', 'Fakturadatum');
  return sql.begin(async (tx) => {
    const [j] = await tx<Job[]>`SELECT ${J} FROM ls_jobs WHERE id = ${id} AND company_id = ${actor.companyId} FOR UPDATE`;
    if (!j) throw new NotFoundError('Arbetet');
    if (j.invoiced_on) throw new ConflictError('Arbetet är redan fakturerat');
    if (d < j.done_on) throw new ValidationError('Fakturadatum före utfört arbete');
    let cap = 0;
    if (j.kind === 'install' && j.pnr) { await lockBuyer(tx, actor.companyId, j.pnr); cap = rotRemaining(await reductionUsed(tx, actor.companyId, j.pnr, d.slice(0, 4))); }
    const r = invoiceLines({ kind: j.kind, labour: j.labour, material: j.material, privateBuyer: !!j.pnr, rotCap: cap });
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `${KINDS[j.kind]}: ${j.customer}${r.rot ? ' med ROT-avdrag' : ''}`, lines: fromSigned(r.lines), sourceType: 'locksmith_job', sourceId: id });
    await tx`UPDATE ls_jobs SET invoiced_on = ${d}, rot = ${r.rot}, voucher_id = ${v.id} WHERE id = ${id}`;
    await auditBy(tx, actor, 'invoice', 'ls_job', id, { gross: r.gross, rot: r.rot });
    return { gross: r.gross, rot: r.rot };
  });
}

export async function addSystem(actor: Actor, input: Record<string, unknown>) {
  const name = str(input, 'name', { required: true, label: 'Låssystem', max: 100 }); const owner = str(input, 'owner', { required: true, label: 'Ägare', max: 200 });
  const signatory = str(input, 'signatory', { required: true, label: 'Behörig beställare', max: 200 });
  const r = await sql<{ id: number }[]>`INSERT INTO ls_systems (company_id, name, owner, signatory) VALUES (${actor.companyId}, ${name}, ${owner}, ${signatory}) ON CONFLICT (company_id, name) DO NOTHING RETURNING id`;
  if (!r.length) throw new ConflictError('Låssystemet finns redan');
  await auditBy(sql, actor, 'create', 'ls_system', r[0].id, { name });
  return name;
}

/** Ny nyckel i ett låssystem – kräver systemets behöriga beställare */
export async function issueKey(actor: Actor, id: number, input: Record<string, unknown>) {
  const holder = str(input, 'holder', { required: true, label: 'Nyckelinnehavare', max: 200 }); const by = str(input, 'authorized_by', { required: true, label: 'Beställare', max: 200 });
  const d = past(input, 'date', 'Datum');
  return sql.begin(async (tx) => {
    const [s] = await tx<{ name: string; signatory: string }[]>`SELECT name, signatory FROM ls_systems WHERE id = ${id} AND company_id = ${actor.companyId} FOR UPDATE`;
    if (!s) throw new NotFoundError('Låssystemet');
    if (!authorized(s.signatory, by)) throw new ValidationError(`Bara systemets behöriga beställare får beställa nycklar till ${s.name}`);
    const [{ n }] = await tx<{ n: number }[]>`SELECT coalesce(max(key_no),0)::int + 1 AS n FROM ls_keys WHERE system_id = ${id}`;
    await tx`INSERT INTO ls_keys (company_id, system_id, holder, key_no, issued_on, authorized_by) VALUES (${actor.companyId}, ${id}, ${holder}, ${n}, ${d}, ${by})`;
    await auditBy(tx, actor, 'key', 'ls_system', id, { n });
    return { name: s.name, n };
  });
}

/** Att göra: utförda arbeten som inte är fakturerade inom en vecka */
export async function todoCount(companyId: number) {
  const [r] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM ls_jobs WHERE company_id = ${companyId} AND invoiced_on IS NULL AND done_on < ${addDays(today(), -INVOICE_DAYS)}`;
  return r.n;
}
