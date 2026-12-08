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
import { ACCOUNTS, STORAGE_DAYS, insurerPaidLines, jobLines, storageDays, storageLines, towingNet } from '@/lib/towing';
import { parseHours } from '@/lib/security-guard';

const NAMES: Record<number, string> = { [ACCOUNTS.towing]: 'Bärgningstjänster, 25 % moms', [ACCOUNTS.storage]: 'Uppställning av fordon, 25 % moms', [ACCOUNTS.insurer]: 'Fordringar på försäkrings- och assistansbolag',
  [ACCOUNTS.vat25]: 'Utgående moms 25 %', [ACCOUNTS.receivable]: 'Kundfordringar' };
const ensure = async (tx: Tx, companyId: number, lines: { account: number }[]) => { for (const l of lines) if (NAMES[l.account]) await tx`INSERT INTO accounts (company_id, number, name) VALUES (${companyId}, ${l.account}, ${NAMES[l.account]}) ON CONFLICT DO NOTHING`; };
const bankOf = (input: Record<string, unknown>) => { const b = int(input, 'bank_account', 'Bankkonto'); if (b < 1900 || b > 1999) throw new ValidationError('Välj ett bankkonto (19xx)'); return b; };
const amt = (input: Record<string, unknown>, k: string, label: string, required = true) => { const s = str(input, k); if (!s) { if (required) throw new ValidationError(`Ange ${label}`); return 0; } const a = parseAmount(s); if (a == null || a < 0 || (required && a === 0)) throw new ValidationError(`Ogiltigt belopp: ${label}`); return a; };
const past = (input: Record<string, unknown>, k: string, label: string) => { const d = date(input, k, label); if (d > today()) throw new ValidationError('Datum framåt i tiden'); return d; };
const normReg = (s: string) => s.toUpperCase().replace(/[\s-]/g, '');

type J = { id: number; regno: string; owner: string; day: string; km: number; hours: number; net: number; gross: number; insurer: string | null; customer_due: number; insurer_due: number; insurer_paid_on: string | null;
  stored: boolean; storage_rate: number; released_on: string | null; storage_gross: number };
const J_ = sql`id, regno, owner, to_char(day,'YYYY-MM-DD') AS day, km::float8 AS km, hours::float8 AS hours, net::float8 AS net, gross::float8 AS gross, insurer, customer_due::float8 AS customer_due, insurer_due::float8 AS insurer_due,
  to_char(insurer_paid_on,'YYYY-MM-DD') AS insurer_paid_on, stored, storage_rate::float8 AS storage_rate, to_char(released_on,'YYYY-MM-DD') AS released_on, storage_gross::float8 AS storage_gross`;

export async function overview(companyId: number) {
  const t = today();
  const rows = await sql<J[]>`SELECT ${J_} FROM tw_jobs WHERE company_id = ${companyId} AND (day >= ${addDays(t, -90)} OR (stored AND released_on IS NULL) OR (insurer_due > 0 AND insurer_paid_on IS NULL))
    ORDER BY (stored AND released_on IS NULL) DESC, day DESC, id DESC LIMIT 200`;
  return { jobs: rows.map((j) => { const onSite = j.stored && !j.released_on; const days = onSite ? storageDays(j.day, t) : 0;
    return { ...j, onSite, days, accrued: days * j.storage_rate, long: onSite && days > STORAGE_DAYS, open: j.insurer_due > 0 && !j.insurer_paid_on }; }) };
}

/** Bärgning faktureras: km och timmar, självrisk hos ägaren i assistansärenden */
export async function addJob(actor: Actor, input: Record<string, unknown>) {
  const regno = normReg(str(input, 'regno', { required: true, label: 'Registreringsnummer', max: 20 })); if (!/^[A-Z0-9]{2,10}$/.test(regno)) throw new ValidationError('Ogiltigt registreringsnummer');
  const owner = str(input, 'owner', { required: true, label: 'Fordonsägare', max: 200 }); const d = past(input, 'day', 'Datum');
  const kmS = str(input, 'km'); const km = kmS ? Number(kmS.replace(',', '.')) : 0; if (!Number.isFinite(km) || km < 0 || km > 5000) throw new ValidationError('Ogiltigt antal kilometer');
  const hours = parseHours(str(input, 'hours') || '0'); if (hours == null) throw new ValidationError('Ogiltigt antal timmar');
  const kmRate = amt(input, 'km_rate', 'kilometerpriset', false), hourRate = amt(input, 'hour_rate', 'timpriset', false);
  const net = towingNet(Math.round(km * 10) / 10, kmRate, hours, hourRate); if (net <= 0) throw new ValidationError('Ange kilometer eller timmar med pris');
  const insurer = str(input, 'insurer', { max: 200 }) || null; const excess = amt(input, 'excess', 'självrisken', false);
  if (excess && !insurer) throw new ValidationError('Ange försäkrings- eller assistansbolaget');
  const stored = str(input, 'stored') === 'on'; const rate = stored ? amt(input, 'storage_rate', 'dygnspriset för uppställning') : 0;
  return sql.begin(async (tx) => {
    const r = jobLines(net, !!insurer, excess);
    const [ins] = await tx<{ id: number }[]>`INSERT INTO tw_jobs (company_id, regno, owner, day, km, hours, net, gross, insurer, customer_due, insurer_due, stored, storage_rate)
      VALUES (${actor.companyId}, ${regno}, ${owner}, ${d}, ${km}, ${hours}, ${net}, ${r.gross}, ${insurer}, ${r.customer}, ${r.insurer}, ${stored}, ${rate}) RETURNING id`;
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `Bärgning ${regno}: ${owner}${insurer ? ` (${insurer})` : ''}`, lines: fromSigned(r.lines), sourceType: 'towing_job', sourceId: ins.id });
    await tx`UPDATE tw_jobs SET voucher_id = ${v.id} WHERE id = ${ins.id}`;
    await auditBy(tx, actor, 'create', 'tw_job', ins.id, { net, insurer_due: r.insurer, stored });
    return r;
  });
}

export async function insurerPaid(actor: Actor, id: number, input: Record<string, unknown>) {
  const d = past(input, 'date', 'Betaldatum'); const bank = bankOf(input);
  return sql.begin(async (tx) => {
    const [j] = await tx<J[]>`SELECT ${J_} FROM tw_jobs WHERE id = ${id} AND company_id = ${actor.companyId} FOR UPDATE`;
    if (!j) throw new NotFoundError('Bärgningen');
    if (!j.insurer_due || j.insurer_paid_on) throw new ConflictError('Det finns ingen obetald del hos bolaget');
    if (d < j.day) throw new ValidationError('Betaldatum före bärgningen');
    const lines = insurerPaidLines(j.insurer_due, bank);
    await ensure(tx, actor.companyId, lines);
    await createVoucher(tx, { actor, date: d, description: `Betalning från ${j.insurer}: ${j.regno}`, lines: fromSigned(lines), sourceType: 'towing_insurer', sourceId: id });
    await tx`UPDATE tw_jobs SET insurer_paid_on = ${d} WHERE id = ${id}`;
    await auditBy(tx, actor, 'insurer_paid', 'tw_job', id, { amount: j.insurer_due });
    return j.insurer_due;
  });
}

/** Fordonet hämtas ut: uppställningsdygnen betalas kontant/kort */
export async function release(actor: Actor, id: number, input: Record<string, unknown>) {
  const d = past(input, 'date', 'Uthämtningsdatum'); const bank = bankOf(input);
  return sql.begin(async (tx) => {
    const [j] = await tx<J[]>`SELECT ${J_} FROM tw_jobs WHERE id = ${id} AND company_id = ${actor.companyId} FOR UPDATE`;
    if (!j) throw new NotFoundError('Bärgningen');
    if (!j.stored || j.released_on) throw new ConflictError('Fordonet står inte på uppställningsplatsen');
    if (d < j.day) throw new ValidationError('Uthämtning före bärgningen');
    const days = storageDays(j.day, d); const r = storageLines(days, j.storage_rate, bank);
    if (r.gross > 0) {
      await ensure(tx, actor.companyId, r.lines);
      await createVoucher(tx, { actor, date: d, description: `Uppställning ${j.regno}, ${days} dygn`, lines: fromSigned(r.lines), sourceType: 'towing_storage', sourceId: id });
    }
    await tx`UPDATE tw_jobs SET released_on = ${d}, storage_gross = ${r.gross} WHERE id = ${id}`;
    await auditBy(tx, actor, 'release', 'tw_job', id, { days, gross: r.gross });
    return { days, gross: r.gross };
  });
}

/** Att göra: fordon som stått på uppställningsplatsen i mer än 30 dygn */
export async function todoCount(companyId: number) {
  const [r] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM tw_jobs WHERE company_id = ${companyId} AND stored AND released_on IS NULL AND day < ${addDays(today(), -STORAGE_DAYS)}`;
  return r.n;
}
