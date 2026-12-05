import 'server-only';
import { sql, type Tx } from '@/lib/db';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors';
import { auditBy } from '@/lib/server/audit';
import { createVoucher } from '@/lib/server/ledger';
import { fromSigned } from '@/lib/ledger-lines';
import { parseAmount } from '@/lib/money';
import { today } from '@/lib/format';
import { date, int, str } from './input';
import type { Actor } from './actor';
import { ACCOUNTS, KIND_LABELS, contribution, cost, fTaxOk, invoiceLines, price, type Kind } from '@/lib/interpreting';

const NAMES: Record<number, string> = { [ACCOUNTS.receivable]: 'Kundfordringar', [ACCOUNTS.sales]: 'Tolktjänster, 25 % moms', [ACCOUNTS.outVat]: 'Utgående moms 25 %' };
const hrs = (input: Record<string, unknown>, k: string, label: string, required = true) => {
  const s = str(input, k); if (!s && !required) return 0;
  const h = Number(s.replace(',', '.'));
  if (!s || !Number.isFinite(h) || h < 0 || h > 24 || Math.abs(h * 100 - Math.round(h * 100)) > 1e-6) throw new ValidationError(`Ange ${label} (högst två decimaler)`);
  return Math.round(h * 100) / 100;
};

type Interp = { id: number; name: string; kind: Kind; languages: string; hourly_cost: number; f_tax_checked_on: string | null };
type Job = { id: number; interpreter_id: number; interpreter: string; kind: Kind; hourly_cost: number; client: string; language: string; job_on: string; hours: number; waiting_hours: number; rate: number; travel: number; net: number | null; vat: number | null; cost: number | null; invoiced_on: string | null; voucher_id: number | null };

export async function overview(companyId: number) {
  const t = today();
  const [interps, jobs] = await Promise.all([
    sql<Interp[]>`SELECT id, name, kind, languages, hourly_cost::float8 AS hourly_cost, to_char(f_tax_checked_on,'YYYY-MM-DD') AS f_tax_checked_on FROM interpreters WHERE company_id = ${companyId} ORDER BY name`,
    sql<Job[]>`SELECT j.id, j.interpreter_id, i.name AS interpreter, i.kind, i.hourly_cost::float8 AS hourly_cost, j.client, j.language, to_char(j.job_on,'YYYY-MM-DD') AS job_on, j.hours::float8 AS hours, j.waiting_hours::float8 AS waiting_hours,
      j.rate::float8 AS rate, j.travel::float8 AS travel, j.net::float8 AS net, j.vat::float8 AS vat, j.cost::float8 AS cost, to_char(j.invoiced_on,'YYYY-MM-DD') AS invoiced_on, j.voucher_id
      FROM interpret_jobs j JOIN interpreters i ON i.id = j.interpreter_id WHERE j.company_id = ${companyId} ORDER BY j.invoiced_on DESC NULLS FIRST, j.job_on DESC, j.id DESC LIMIT 300`,
  ]);
  const rows = jobs.map((j) => {
    const net = j.net ?? price({ hours: j.hours, waiting: j.waiting_hours, rate: j.rate, travel: j.travel });
    const c = j.cost ?? cost({ hours: j.hours, waiting: j.waiting_hours, hourlyCost: j.hourly_cost, travel: j.travel });
    return { ...j, price: net, costCalc: c, ...contribution(net, c), done: j.job_on < t, overdue: !j.invoiced_on && j.job_on < t };
  });
  return { interpreters: interps.map((i) => ({ ...i, label: KIND_LABELS[i.kind], fTaxOk: fTaxOk(i.kind, i.f_tax_checked_on, t) })), jobs: rows,
    total: rows.filter((r) => r.invoiced_on).reduce((s, r) => ({ net: s.net + r.price, tb: s.tb + r.tb }), { net: 0, tb: 0 }) };
}

export async function addInterpreter(actor: Actor, input: Record<string, unknown>) {
  const name = str(input, 'name', { required: true, label: 'Namn', max: 200 });
  const kind = str(input, 'kind') as Kind;
  if (!['freelance', 'employee'].includes(kind)) throw new ValidationError('Välj frilans eller anställd');
  const languages = str(input, 'languages', { required: true, label: 'Språk', max: 300 });
  const hc = parseAmount(str(input, 'hourly_cost'));
  if (hc == null || hc < 0) throw new ValidationError('Ange kostnad per timme');
  const checked = kind === 'freelance' ? date(input, 'f_tax_checked_on', 'F-skatt kontrollerad', false) || null : null;
  if (checked && checked > today()) throw new ValidationError('Kontrolldatum i framtiden');
  const r = await sql<{ id: number }[]>`INSERT INTO interpreters (company_id, name, kind, languages, hourly_cost, f_tax_checked_on) VALUES (${actor.companyId}, ${name}, ${kind}, ${languages}, ${hc}, ${checked}) ON CONFLICT (company_id, name) DO NOTHING RETURNING id`;
  if (!r.length) throw new ConflictError('Tolken finns redan');
  await auditBy(sql, actor, 'create', 'interpreter', r[0].id, { kind });
  return kind === 'freelance' && !checked;
}

export async function checkFTax(actor: Actor, interpreterId: number) {
  const r = await sql`UPDATE interpreters SET f_tax_checked_on = ${today()} WHERE id = ${interpreterId} AND company_id = ${actor.companyId} AND kind = 'freelance' RETURNING id`;
  if (!r.length) throw new NotFoundError('Frilanstolken');
  await auditBy(sql, actor, 'f_tax_check', 'interpreter', interpreterId, {});
}

export async function addJob(actor: Actor, input: Record<string, unknown>) {
  const interpreterId = int(input, 'interpreter_id', 'Tolk');
  const client = str(input, 'client', { required: true, label: 'Beställare', max: 200 });
  const language = str(input, 'language', { required: true, label: 'Språk', max: 100 });
  const on = date(input, 'job_on', 'Datum');
  const hours = hrs(input, 'hours', 'timmar'); if (!hours) throw new ValidationError('Ange timmar');
  const waiting = hrs(input, 'waiting_hours', 'tidsspillan', false);
  const rate = parseAmount(str(input, 'rate'));
  if (rate == null || rate <= 0) throw new ValidationError('Ange timpriset');
  const travel = str(input, 'travel') ? parseAmount(str(input, 'travel')) : 0;
  if (travel == null || travel < 0) throw new ValidationError('Ogiltig reseersättning');
  return sql.begin(async (tx) => {
    const [i] = await tx<Interp[]>`SELECT id, name, kind, languages, hourly_cost::float8 AS hourly_cost, to_char(f_tax_checked_on,'YYYY-MM-DD') AS f_tax_checked_on FROM interpreters WHERE id = ${interpreterId} AND company_id = ${actor.companyId}`;
    if (!i) throw new NotFoundError('Tolken');
    const [r] = await tx<{ id: number }[]>`INSERT INTO interpret_jobs (company_id, interpreter_id, client, language, job_on, hours, waiting_hours, rate, travel) VALUES (${actor.companyId}, ${interpreterId}, ${client}, ${language}, ${on}, ${hours}, ${waiting}, ${rate}, ${travel}) RETURNING id`;
    await auditBy(tx, actor, 'create', 'interpret_job', r.id, { hours, rate });
    const net = price({ hours, waiting, rate, travel }), c = cost({ hours, waiting, hourlyCost: i.hourly_cost, travel });
    return { net, ...contribution(net, c), fTaxOk: fTaxOk(i.kind, i.f_tax_checked_on, today()) };
  });
}

export async function invoiceJob(actor: Actor, jobId: number, input: Record<string, unknown>) {
  const d = date(input, 'date', 'Fakturadatum');
  return sql.begin(async (tx) => {
    const [j] = await tx<Job[]>`SELECT j.id, j.client, j.language, to_char(j.job_on,'YYYY-MM-DD') AS job_on, j.hours::float8 AS hours, j.waiting_hours::float8 AS waiting_hours, j.rate::float8 AS rate, j.travel::float8 AS travel, j.invoiced_on, i.hourly_cost::float8 AS hourly_cost
      FROM interpret_jobs j JOIN interpreters i ON i.id = j.interpreter_id WHERE j.id = ${jobId} AND j.company_id = ${actor.companyId} FOR UPDATE OF j`;
    if (!j) throw new NotFoundError('Uppdraget');
    if (j.invoiced_on) throw new ConflictError('Uppdraget är redan fakturerat');
    if (d < j.job_on) throw new ValidationError('Uppdraget är inte utfört ännu');
    const net = price({ hours: j.hours, waiting: j.waiting_hours, rate: j.rate, travel: j.travel });
    const c = cost({ hours: j.hours, waiting: j.waiting_hours, hourlyCost: j.hourly_cost, travel: j.travel });
    const r = invoiceLines(net);
    for (const l of r.lines) if (NAMES[l.account]) await tx`INSERT INTO accounts (company_id, number, name) VALUES (${actor.companyId}, ${l.account}, ${NAMES[l.account]}) ON CONFLICT DO NOTHING`;
    const v = await createVoucher(tx, { actor, date: d, description: `Tolkuppdrag ${j.job_on} ${j.language}: ${j.client}`, lines: fromSigned(r.lines), sourceType: 'interpret_job', sourceId: jobId });
    await tx`UPDATE interpret_jobs SET net = ${net}, vat = ${r.vat}, cost = ${c}, invoiced_on = ${d}, voucher_id = ${v.id} WHERE id = ${jobId}`;
    await auditBy(tx, actor, 'invoice', 'interpret_job', jobId, { net, vat: r.vat });
    return { net, vat: r.vat };
  });
}

/** Att göra: utförda uppdrag som inte fakturerats */
export async function todoCount(companyId: number) {
  const [r] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM interpret_jobs WHERE company_id = ${companyId} AND invoiced_on IS NULL AND job_on < ${today()}`;
  return r.n;
}
