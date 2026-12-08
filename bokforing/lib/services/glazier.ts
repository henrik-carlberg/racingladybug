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
import { ACCOUNTS, INSURER_DAYS, insurerPaidLines, invoiceLines } from '@/lib/glazier';

const NAMES: Record<number, string> = { [ACCOUNTS.labour]: 'Glasarbete, 25 % moms', [ACCOUNTS.material]: 'Glas och material, 25 % moms', [ACCOUNTS.insurer]: 'Fordringar på försäkringsbolag',
  [ACCOUNTS.rot]: 'Fordran Skatteverket ROT/RUT', [ACCOUNTS.vat25]: 'Utgående moms 25 %', [ACCOUNTS.receivable]: 'Kundfordringar' };
const ensure = async (tx: Tx, companyId: number, lines: { account: number }[]) => { for (const l of lines) if (NAMES[l.account]) await tx`INSERT INTO accounts (company_id, number, name) VALUES (${companyId}, ${l.account}, ${NAMES[l.account]}) ON CONFLICT DO NOTHING`; };
const bankOf = (input: Record<string, unknown>) => { const b = int(input, 'bank_account', 'Bankkonto'); if (b < 1900 || b > 1999) throw new ValidationError('Välj ett bankkonto (19xx)'); return b; };
const amt = (input: Record<string, unknown>, k: string, label: string, required = true) => { const s = str(input, k); if (!s) { if (required) throw new ValidationError(`Ange ${label}`); return 0; } const a = parseAmount(s); if (a == null || a < 0 || (required && a === 0)) throw new ValidationError(`Ogiltigt belopp: ${label}`); return a; };
const past = (input: Record<string, unknown>, k: string, label: string) => { const d = date(input, k, label); if (d > today()) throw new ValidationError('Datum framåt i tiden'); return d; };

type GJob = { id: number; customer: string; pnr: string | null; insurer: string | null; deductible: number; labour: number; material: number; day: string; gross: number; rot: number; insurer_due: number; insurer_paid_on: string | null };
const G = sql`id, customer, pnr, insurer, deductible::float8 AS deductible, labour::float8 AS labour, material::float8 AS material, to_char(day,'YYYY-MM-DD') AS day, gross::float8 AS gross, rot::float8 AS rot,
  insurer_due::float8 AS insurer_due, to_char(insurer_paid_on,'YYYY-MM-DD') AS insurer_paid_on`;

export async function overview(companyId: number) {
  const t = today();
  const rows = await sql<GJob[]>`SELECT ${G} FROM gl_jobs WHERE company_id = ${companyId} AND (day >= ${addDays(t, -90)} OR (insurer_due > 0 AND insurer_paid_on IS NULL)) ORDER BY (insurer_due > 0 AND insurer_paid_on IS NULL) DESC, day DESC, id DESC LIMIT 200`;
  return { jobs: rows.map((j) => ({ ...j, pnr: j.pnr ? maskPnr(j.pnr) : null, open: j.insurer_due > 0 && !j.insurer_paid_on, late: j.insurer_due > 0 && !j.insurer_paid_on && j.day < addDays(t, -INSURER_DAYS) })) };
}

/** Utfört glasarbete faktureras: kund, försäkringsbolag och eventuellt ROT */
export async function invoiceJob(actor: Actor, input: Record<string, unknown>) {
  const customer = str(input, 'customer', { required: true, label: 'Kund', max: 200 });
  const pnr = normPnr(str(input, 'pnr', { max: 20 })) || null; if (pnr && !validPnr(pnr)) throw new ValidationError('Ange personnumret med tolv siffror (ÅÅÅÅMMDDNNNN)');
  const insurer = str(input, 'insurer', { max: 200 }) || null; const deductible = amt(input, 'deductible', 'självrisken', false);
  if (deductible && !insurer) throw new ValidationError('Ange försäkringsbolaget');
  const labour = amt(input, 'labour', 'arbetet exklusive moms', false), material = amt(input, 'material', 'material exklusive moms', false);
  if (labour + material === 0) throw new ValidationError('Ange arbete eller material');
  const d = past(input, 'day', 'Fakturadatum');
  return sql.begin(async (tx) => {
    let cap = 0;
    if (pnr && !insurer) { await lockBuyer(tx, actor.companyId, pnr); cap = rotRemaining(await reductionUsed(tx, actor.companyId, pnr, d.slice(0, 4))); }
    const r = invoiceLines({ labour, material, privateBuyer: !!pnr, insured: !!insurer, deductible, rotCap: cap });
    if (insurer && deductible > r.gross) throw new ValidationError('Självrisken är större än fakturan – fakturera kunden direkt');
    const [ins] = await tx<{ id: number }[]>`INSERT INTO gl_jobs (company_id, customer, pnr, insurer, deductible, labour, material, day, gross, rot, insurer_due)
      VALUES (${actor.companyId}, ${customer}, ${insurer ? null : pnr}, ${insurer}, ${deductible}, ${labour}, ${material}, ${d}, ${r.gross}, ${r.rot}, ${r.insurer}) RETURNING id`;
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `Glasarbete: ${customer}${insurer ? ` (försäkring ${insurer})` : ''}${r.rot ? ' med ROT-avdrag' : ''}`, lines: fromSigned(r.lines), sourceType: 'glazier_job', sourceId: ins.id });
    await tx`UPDATE gl_jobs SET voucher_id = ${v.id} WHERE id = ${ins.id}`;
    await auditBy(tx, actor, 'invoice', 'gl_job', ins.id, { gross: r.gross, rot: r.rot, insurer: r.insurer });
    return r;
  });
}

export async function insurerPaid(actor: Actor, id: number, input: Record<string, unknown>) {
  const d = past(input, 'date', 'Betaldatum'); const bank = bankOf(input);
  return sql.begin(async (tx) => {
    const [j] = await tx<GJob[]>`SELECT ${G} FROM gl_jobs WHERE id = ${id} AND company_id = ${actor.companyId} FOR UPDATE`;
    if (!j) throw new NotFoundError('Arbetet');
    if (!j.insurer_due || j.insurer_paid_on) throw new ConflictError('Det finns ingen obetald försäkringsdel');
    if (d < j.day) throw new ValidationError('Betaldatum före fakturan');
    const lines = insurerPaidLines(j.insurer_due, bank);
    await ensure(tx, actor.companyId, lines);
    await createVoucher(tx, { actor, date: d, description: `Betalning från ${j.insurer}: ${j.customer}`, lines: fromSigned(lines), sourceType: 'glazier_insurer', sourceId: id });
    await tx`UPDATE gl_jobs SET insurer_paid_on = ${d} WHERE id = ${id}`;
    await auditBy(tx, actor, 'insurer_paid', 'gl_job', id, { amount: j.insurer_due });
    return j.insurer_due;
  });
}

/** Att göra: fordringar på försäkringsbolag som är obetalda efter 30 dagar */
export async function todoCount(companyId: number) {
  const [r] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM gl_jobs WHERE company_id = ${companyId} AND insurer_due > 0 AND insurer_paid_on IS NULL AND day < ${addDays(today(), -INSURER_DAYS)}`;
  return r.n;
}
