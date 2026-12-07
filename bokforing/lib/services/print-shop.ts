import 'server-only';
import { sql, type Tx } from '@/lib/db';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors';
import { auditBy } from '@/lib/server/audit';
import { createVoucher } from '@/lib/server/ledger';
import { fromSigned } from '@/lib/ledger-lines';
import { parseAmount } from '@/lib/money';
import { today } from '@/lib/format';
import { date, str } from './input';
import type { Actor } from './actor';
import { ACCOUNTS, SPOILAGE_WARN_PCT, deliverLines, printLines, rateOf, spoilagePct } from '@/lib/print-shop';

const NAMES: Record<number, string> = { [ACCOUNTS.print]: 'Trycksaker, 25 % moms', [ACCOUNTS.books]: 'Tryck av böcker och tidskrifter, 6 % moms', [ACCOUNTS.vat25]: 'Utgående moms 25 %', [ACCOUNTS.vat6]: 'Utgående moms 6 %',
  [ACCOUNTS.receivable]: 'Kundfordringar', [ACCOUNTS.stock]: 'Lager av handelsvaror', [ACCOUNTS.wip]: 'Pågående arbeten, tryckeri', [ACCOUNTS.cost]: 'Inköp material och varor', [ACCOUNTS.spoilage]: 'Makulatur' };
const ensure = async (tx: Tx, companyId: number, lines: { account: number }[]) => { for (const l of lines) if (NAMES[l.account]) await tx`INSERT INTO accounts (company_id, number, name) VALUES (${companyId}, ${l.account}, ${NAMES[l.account]}) ON CONFLICT DO NOTHING`; };
const amt = (input: Record<string, unknown>, k: string, label: string, required = true) => { const s = str(input, k); if (!s) { if (required) throw new ValidationError(`Ange ${label}`); return 0; } const a = parseAmount(s); if (a == null || a < 0 || (required && a === 0)) throw new ValidationError(`Ogiltigt belopp: ${label}`); return a; };
const past = (input: Record<string, unknown>, k: string, label: string) => { const d = date(input, k, label); if (d > today()) throw new ValidationError('Datum framåt i tiden'); return d; };

type Job = { id: number; customer: string; title: string; kind: 'print' | 'books'; quote: number; quoted_on: string; confirmed_on: string | null; printed_on: string | null; paper_cost: number; spoilage: number; delivered_on: string | null };
const JOB = sql`id, customer, title, kind, quote::float8 AS quote, to_char(quoted_on,'YYYY-MM-DD') AS quoted_on, to_char(confirmed_on,'YYYY-MM-DD') AS confirmed_on, to_char(printed_on,'YYYY-MM-DD') AS printed_on,
  paper_cost::float8 AS paper_cost, spoilage::float8 AS spoilage, to_char(delivered_on,'YYYY-MM-DD') AS delivered_on`;

export async function overview(companyId: number) {
  const jobs = await sql<Job[]>`SELECT ${JOB} FROM print_jobs WHERE company_id = ${companyId} ORDER BY (delivered_on IS NULL) DESC, quoted_on DESC, id DESC LIMIT 200`;
  return {
    jobs: jobs.map((j) => ({ ...j, rate: rateOf(j.kind), spoilagePct: spoilagePct(j.paper_cost, j.spoilage), spoilageWarn: spoilagePct(j.paper_cost, j.spoilage) > SPOILAGE_WARN_PCT })),
    wip: jobs.filter((j) => j.printed_on && !j.delivered_on).reduce((s, j) => s + j.paper_cost, 0),
  };
}

export async function quote(actor: Actor, input: Record<string, unknown>) {
  const customer = str(input, 'customer', { required: true, label: 'Kund', max: 200 }); const title = str(input, 'title', { required: true, label: 'Jobb', max: 200 });
  const kind = str(input, 'kind');
  if (kind !== 'print' && kind !== 'books') throw new ValidationError('Välj typ av trycksak');
  const q = amt(input, 'quote', 'offertpriset exklusive moms'); const d = past(input, 'quoted_on', 'Offertdatum');
  const [r] = await sql<{ id: number }[]>`INSERT INTO print_jobs (company_id, customer, title, kind, quote, quoted_on) VALUES (${actor.companyId}, ${customer}, ${title}, ${kind}, ${q}, ${d}) RETURNING id`;
  await auditBy(sql, actor, 'create', 'print_job', r.id, { kind, quote: q });
}

const lock = async (tx: Tx, actor: Actor, id: number) => {
  const [j] = await tx<Job[]>`SELECT ${JOB} FROM print_jobs WHERE id = ${id} AND company_id = ${actor.companyId} FOR UPDATE`;
  if (!j) throw new NotFoundError('Jobbet');
  if (j.delivered_on) throw new ConflictError('Jobbet är redan levererat');
  return j;
};

export async function confirm(actor: Actor, id: number, input: Record<string, unknown>) {
  const d = past(input, 'date', 'Datum');
  return sql.begin(async (tx) => {
    const j = await lock(tx, actor, id);
    if (j.confirmed_on) throw new ConflictError('Jobbet är redan orderbekräftat');
    if (d < j.quoted_on) throw new ValidationError('Datum före offerten');
    await tx`UPDATE print_jobs SET confirmed_on = ${d} WHERE id = ${id}`;
    await auditBy(tx, actor, 'confirm', 'print_job', id, {});
  });
}

/** Tryckt: pappret flyttas till pågående arbete och makulaturen kostnadsförs */
export async function print(actor: Actor, id: number, input: Record<string, unknown>) {
  const d = past(input, 'date', 'Datum'); const paper = amt(input, 'paper_cost', 'papperskostnaden'); const spoilage = amt(input, 'spoilage', 'makulaturen', false);
  return sql.begin(async (tx) => {
    const j = await lock(tx, actor, id);
    if (!j.confirmed_on) throw new ValidationError('Jobbet måste vara orderbekräftat innan det trycks');
    if (j.printed_on) throw new ConflictError('Jobbet är redan tryckt');
    if (d < j.confirmed_on) throw new ValidationError('Datum före orderbekräftelsen');
    const lines = printLines({ paper, spoilage });
    await ensure(tx, actor.companyId, lines);
    await createVoucher(tx, { actor, date: d, description: `Papper till tryckjobb: ${j.title}`, lines: fromSigned(lines), sourceType: 'print_paper', sourceId: id });
    await tx`UPDATE print_jobs SET printed_on = ${d}, paper_cost = ${paper}, spoilage = ${spoilage} WHERE id = ${id}`;
    await auditBy(tx, actor, 'print', 'print_job', id, { paper, spoilage });
    return spoilagePct(paper, spoilage);
  });
}

export async function deliver(actor: Actor, id: number, input: Record<string, unknown>) {
  const d = past(input, 'date', 'Datum');
  return sql.begin(async (tx) => {
    const j = await lock(tx, actor, id);
    if (!j.printed_on) throw new ValidationError('Jobbet är inte tryckt');
    if (d < j.printed_on) throw new ValidationError('Datum före tryckningen');
    const r = deliverLines({ net: j.quote, kind: j.kind, paper: j.paper_cost });
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `Levererat tryckjobb: ${j.title}`, lines: fromSigned(r.lines), sourceType: 'print_delivery', sourceId: id });
    await tx`UPDATE print_jobs SET delivered_on = ${d}, voucher_id = ${v.id} WHERE id = ${id}`;
    await auditBy(tx, actor, 'deliver', 'print_job', id, {});
    return r.gross;
  });
}

/** Att göra: tryckta jobb som inte levererats */
export async function todoCount(companyId: number) {
  const [r] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM print_jobs WHERE company_id = ${companyId} AND printed_on IS NOT NULL AND delivered_on IS NULL`;
  return r.n;
}
