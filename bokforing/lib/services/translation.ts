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
import { ACCOUNTS, MARKETS, UNITS, type Market, type Unit, foreignVatNo, freelanceLines, invoiceLines, jobNet, marginPct, parsePair } from '@/lib/translation';

const NAMES: Record<number, string> = { [ACCOUNTS.se]: 'Översättning Sverige, 25 % moms', [ACCOUNTS.eu]: 'Översättning till EU-företag, omvänd skattskyldighet', [ACCOUNTS.world]: 'Översättning till kunder utanför EU',
  [ACCOUNTS.freelance]: 'Frilansande översättare (underkonsulter)', [ACCOUNTS.receivable]: 'Kundfordringar', [ACCOUNTS.vat25]: 'Utgående moms 25 %', [ACCOUNTS.inVat]: 'Ingående moms' };
const ensure = async (tx: Tx, companyId: number, lines: { account: number }[]) => { for (const l of lines) if (NAMES[l.account]) await tx`INSERT INTO accounts (company_id, number, name) VALUES (${companyId}, ${l.account}, ${NAMES[l.account]}) ON CONFLICT DO NOTHING`; };
const bankOf = (input: Record<string, unknown>) => { const b = int(input, 'bank_account', 'Bankkonto'); if (b < 1900 || b > 1999) throw new ValidationError('Välj ett bankkonto (19xx)'); return b; };
const amt = (input: Record<string, unknown>, k: string, label: string, required = true) => { const s = str(input, k); if (!s) { if (required) throw new ValidationError(`Ange ${label}`); return 0; } const a = parseAmount(s); if (a == null || a < 0 || (required && a === 0)) throw new ValidationError(`Ogiltigt belopp: ${label}`); return a; };
const past = (input: Record<string, unknown>, k: string, label: string) => { const d = date(input, k, label); if (d > today()) throw new ValidationError('Datum framåt i tiden'); return d; };
type Job = { id: number; customer: string; market: Market; vat_no: string | null; pair: string; unit: Unit; qty: number; unit_price: number; net: number; cost: number; due_on: string; invoiced_on: string | null };
const JCOLS = sql`id, customer, market, vat_no, pair, unit, qty, unit_price::float8 AS unit_price, net::float8 AS net, cost::float8 AS cost, to_char(due_on,'YYYY-MM-DD') AS due_on, to_char(invoiced_on,'YYYY-MM-DD') AS invoiced_on`;
async function jobOf(tx: Tx, companyId: number, id: number) {
  const [j] = await tx<Job[]>`SELECT ${JCOLS} FROM ot_jobs WHERE id = ${id} AND company_id = ${companyId} FOR UPDATE`;
  if (!j) throw new NotFoundError('Uppdraget finns inte'); return j;
}

export async function overview(companyId: number) {
  const t = today();
  const [jobs, pairs] = await Promise.all([
    sql<Job[]>`SELECT ${JCOLS} FROM ot_jobs WHERE company_id = ${companyId} AND (invoiced_on IS NULL OR invoiced_on >= ${addDays(t, -180)}) ORDER BY invoiced_on IS NOT NULL, due_on, id LIMIT 200`,
    sql<{ pair: string; jobs: number; net: number; cost: number }[]>`SELECT pair, count(*)::int AS jobs, sum(net)::float8 AS net, sum(cost)::float8 AS cost FROM ot_jobs WHERE company_id = ${companyId} AND invoiced_on >= ${addDays(t, -365)} GROUP BY pair ORDER BY sum(net) DESC`,
  ]);
  const m = (j: Job) => ({ ...j, margin: j.net - j.cost, pct: marginPct(j.net, j.cost), late: !j.invoiced_on && j.due_on < t });
  return { open: jobs.filter((j) => !j.invoiced_on).map(m), invoiced: jobs.filter((j) => j.invoiced_on).map(m), pairs: pairs.map((p) => ({ ...p, margin: p.net - p.cost, pct: marginPct(p.net, p.cost) })) };
}

export async function job(actor: Actor, input: Record<string, unknown>) {
  const customer = str(input, 'customer', { required: true, label: 'Kund', max: 200 });
  const market = str(input, 'market') as Market; if (!(market in MARKETS)) throw new ValidationError('Välj var kunden finns');
  const vatNo = market === 'eu' ? foreignVatNo(str(input, 'vat_no', { max: 20 })) : null; if (market === 'eu' && !vatNo) throw new ValidationError('Ange kundens momsregistreringsnummer i ett annat EU-land');
  const pair = parsePair(str(input, 'pair', { max: 20 })); if (!pair) throw new ValidationError('Ange språkpar som sv-en');
  const unit = str(input, 'unit') as Unit; if (!(unit in UNITS)) throw new ValidationError('Välj ord eller timmar');
  const qty = int(input, 'qty', 'Antal'); if (qty < 1 || qty > 10_000_000) throw new ValidationError('Ange antal ord eller timmar');
  const unitPrice = amt(input, 'unit_price', 'priset per enhet exklusive moms'); const net = jobNet(qty, unitPrice); if (net < 1) throw new ValidationError('Uppdragets värde blir noll');
  const due = date(input, 'due_on', 'Leverans');
  const [ins] = await sql<{ id: number }[]>`INSERT INTO ot_jobs (company_id, customer, market, vat_no, pair, unit, qty, unit_price, net, due_on) VALUES (${actor.companyId}, ${customer}, ${market}, ${vatNo}, ${pair}, ${unit}, ${qty}, ${unitPrice}, ${net}, ${due}) RETURNING id`;
  await auditBy(sql, actor, 'job', 'ot_job', ins.id, { market, pair, net });
  return net;
}

/** Frilansarens faktura på uppdraget */
export async function freelance(actor: Actor, id: number, input: Record<string, unknown>) {
  const translator = str(input, 'translator', { required: true, label: 'Översättare', max: 200 }); const gross = amt(input, 'gross', 'beloppet inklusive moms');
  const rate = int(input, 'rate', 'Moms'); if (rate !== 25 && rate !== 0) throw new ValidationError('Välj momssats'); const d = past(input, 'day', 'Datum'); const bank = bankOf(input);
  return sql.begin(async (tx) => {
    const j = await jobOf(tx, actor.companyId, id); if (j.invoiced_on) throw new ConflictError('Uppdraget är redan fakturerat');
    const r = freelanceLines(gross, rate, bank);
    const [ins] = await tx<{ id: number }[]>`INSERT INTO ot_costs (company_id, job_id, translator, net, day) VALUES (${actor.companyId}, ${id}, ${translator}, ${r.net}, ${d}) RETURNING id`;
    await ensure(tx, actor.companyId, r.lines);
    await createVoucher(tx, { actor, date: d, description: `Översättare ${translator}: ${j.customer} ${j.pair}`, lines: fromSigned(r.lines), sourceType: 'translation_cost', sourceId: ins.id });
    await tx`UPDATE ot_jobs SET cost = cost + ${r.net} WHERE id = ${id}`;
    await auditBy(tx, actor, 'freelance', 'ot_job', id, { net: r.net });
    return r.net;
  });
}

/** Fakturering efter var kunden finns: Sverige 25 %, EU-företag omvänd skattskyldighet, utanför EU utan moms */
export async function invoice(actor: Actor, id: number, input: Record<string, unknown>) {
  const d = past(input, 'day', 'Fakturerad');
  return sql.begin(async (tx) => {
    const j = await jobOf(tx, actor.companyId, id); if (j.invoiced_on) throw new ConflictError('Uppdraget är redan fakturerat');
    const r = invoiceLines(j.market, j.net); await ensure(tx, actor.companyId, r.lines);
    const note = j.market === 'eu' ? ` (omvänd skattskyldighet, ${j.vat_no})` : j.market === 'world' ? ' (utanför EU)' : '';
    await createVoucher(tx, { actor, date: d, description: `Översättning ${j.pair} ${j.qty} ${UNITS[j.unit]}: ${j.customer}${note}`, lines: fromSigned(r.lines), sourceType: 'translation_invoice', sourceId: id });
    await tx`UPDATE ot_jobs SET invoiced_on = ${d} WHERE id = ${id}`;
    await auditBy(tx, actor, 'invoice', 'ot_job', id, { net: j.net, vat: r.vat });
    return r.vat;
  });
}

/** Att göra: uppdrag som passerat leveransdatum utan att faktureras */
export async function todoCount(companyId: number) {
  const [r] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM ot_jobs WHERE company_id = ${companyId} AND invoiced_on IS NULL AND due_on < ${today()}`; return r.n;
}
