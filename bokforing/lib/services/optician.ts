import 'server-only';
import { sql, type Tx } from '@/lib/db';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors';
import { auditBy } from '@/lib/server/audit';
import { createVoucher } from '@/lib/server/ledger';
import { fromSigned } from '@/lib/ledger-lines';
import { parseAmount } from '@/lib/money';
import { addDays, today } from '@/lib/format';
import { date, int, str } from './input';
import type { Actor } from './actor';
import { ACCOUNTS, SUBSIDY_WARN_DAYS, deliveryLines, examLines, glassesLines, lensSaleLines, slice, subsidyPaidLines } from '@/lib/optician';

const NAMES: Record<number, string> = { [ACCOUNTS.exam]: 'Försäljning momsfri', [ACCOUNTS.glasses]: 'Glasögon, 25 % moms', [ACCOUNTS.lenses]: 'Kontaktlinser, 25 % moms', [ACCOUNTS.lensAdvance]: 'Förskott linsabonnemang', [ACCOUNTS.region]: 'Fordran på regionen, glasögonbidrag', [ACCOUNTS.vat]: 'Utgående moms 25 %' };
const ensure = async (tx: Tx, companyId: number, lines: { account: number }[]) => { for (const l of lines) if (NAMES[l.account]) await tx`INSERT INTO accounts (company_id, number, name) VALUES (${companyId}, ${l.account}, ${NAMES[l.account]}) ON CONFLICT DO NOTHING`; };
const bankOf = (input: Record<string, unknown>) => { const b = int(input, 'bank_account', 'Bankkonto'); if (b < 1900 || b > 1999) throw new ValidationError('Välj ett bankkonto (19xx)'); return b; };
const amt = (input: Record<string, unknown>, k: string, label: string, required = true) => { const s = str(input, k); if (!s) { if (required) throw new ValidationError(`Ange ${label}`); return 0; } const a = parseAmount(s); if (a == null || a < 0 || (required && a === 0)) throw new ValidationError(`Ogiltigt belopp: ${label}`); return a; };
const past = (input: Record<string, unknown>, k: string, label: string) => { const d = date(input, k, label); if (d > today()) throw new ValidationError('Datum framåt i tiden'); return d; };

type Sale = { id: number; customer: string; kind: 'exam' | 'glasses'; sold_on: string; gross: number; net: number; vat: number; subsidy: number; subsidy_paid_on: string | null };
type Sub = { id: number; customer: string; deliveries: number; delivered: number; gross: number; net: number; vat: number; sold_on: string };
const SALE = sql`id, customer, kind, to_char(sold_on,'YYYY-MM-DD') AS sold_on, gross::float8 AS gross, net::float8 AS net, vat::float8 AS vat, subsidy::float8 AS subsidy, to_char(subsidy_paid_on,'YYYY-MM-DD') AS subsidy_paid_on`;
const SUB = sql`id, customer, deliveries, delivered, gross::float8 AS gross, net::float8 AS net, vat::float8 AS vat, to_char(sold_on,'YYYY-MM-DD') AS sold_on`;

export async function overview(companyId: number) {
  const [sales, subs] = await Promise.all([
    sql<Sale[]>`SELECT ${SALE} FROM optic_sales WHERE company_id = ${companyId} ORDER BY (subsidy > 0 AND subsidy_paid_on IS NULL) DESC, sold_on DESC, id DESC LIMIT 300`,
    sql<Sub[]>`SELECT ${SUB} FROM optic_lens_subs WHERE company_id = ${companyId} ORDER BY (delivered < deliveries) DESC, sold_on DESC, id DESC LIMIT 300`,
  ]);
  const old = addDays(today(), -SUBSIDY_WARN_DAYS);
  const rows = sales.map((s) => ({ ...s, subsidyOpen: s.subsidy > 0 && !s.subsidy_paid_on, subsidyLate: s.subsidy > 0 && !s.subsidy_paid_on && s.sold_on < old }));
  return { sales: rows, subs, regionOpen: rows.filter((s) => s.subsidyOpen).reduce((a, s) => a + s.subsidy, 0), lensDeferred: subs.reduce((a, s) => a + s.net - slice(s.net, s.deliveries, 0, s.delivered), 0) };
}

/** Synundersökning (momsfri) eller glasögon (25 % moms, ev. med regionens bidrag) */
export async function sell(actor: Actor, input: Record<string, unknown>) {
  const customer = str(input, 'customer', { required: true, label: 'Kund', max: 200 });
  const kind = str(input, 'kind');
  if (kind !== 'exam' && kind !== 'glasses') throw new ValidationError('Välj typ');
  const d = past(input, 'sold_on', 'Datum'); const gross = amt(input, 'gross', 'priset inklusive moms'); const bank = bankOf(input);
  const subsidy = kind === 'glasses' ? amt(input, 'subsidy', 'bidrag', false) : 0;
  if (subsidy > gross) throw new ValidationError('Bidraget är större än priset');
  return sql.begin(async (tx) => {
    const r = kind === 'exam' ? examLines(gross, bank) : glassesLines({ gross, subsidy, bank });
    const [s] = await tx<{ id: number }[]>`INSERT INTO optic_sales (company_id, customer, kind, sold_on, gross, net, vat, subsidy) VALUES (${actor.companyId}, ${customer}, ${kind}, ${d}, ${gross}, ${r.net}, ${r.vat}, ${subsidy}) RETURNING id`;
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `${kind === 'exam' ? 'Synundersökning' : 'Glasögon'}: ${customer}${subsidy ? ' (glasögonbidrag)' : ''}`, lines: fromSigned(r.lines), sourceType: 'optic_sale', sourceId: s.id });
    await tx`UPDATE optic_sales SET voucher_id = ${v.id} WHERE id = ${s.id}`;
    await auditBy(tx, actor, 'create', 'optic_sale', s.id, { kind, gross, subsidy });
    return { vat: r.vat, subsidy };
  });
}

export async function subsidyPaid(actor: Actor, id: number, input: Record<string, unknown>) {
  const d = past(input, 'date', 'Datum'); const bank = bankOf(input);
  return sql.begin(async (tx) => {
    const [s] = await tx<Sale[]>`SELECT ${SALE} FROM optic_sales WHERE id = ${id} AND company_id = ${actor.companyId} FOR UPDATE`;
    if (!s) throw new NotFoundError('Försäljningen');
    if (!s.subsidy) throw new ValidationError('Inget bidrag');
    if (s.subsidy_paid_on) throw new ConflictError('Bidraget är redan betalt');
    if (d < s.sold_on) throw new ValidationError('Datum före försäljningen');
    const lines = subsidyPaidLines(s.subsidy, bank);
    await ensure(tx, actor.companyId, lines);
    await createVoucher(tx, { actor, date: d, description: `Glasögonbidrag från regionen: ${s.customer}`, lines: fromSigned(lines), sourceType: 'optic_subsidy', sourceId: id });
    await tx`UPDATE optic_sales SET subsidy_paid_on = ${d} WHERE id = ${id}`;
    await auditBy(tx, actor, 'paid', 'optic_sale', id, { subsidy: s.subsidy });
    return s.subsidy;
  });
}

export async function sellSub(actor: Actor, input: Record<string, unknown>) {
  const customer = str(input, 'customer', { required: true, label: 'Kund', max: 200 });
  const deliveries = int(input, 'deliveries', 'Antal leveranser');
  if (deliveries < 1 || deliveries > 24) throw new ValidationError('1–24 leveranser');
  const d = past(input, 'sold_on', 'Datum'); const gross = amt(input, 'gross', 'priset inklusive moms'); const bank = bankOf(input);
  return sql.begin(async (tx) => {
    const r = lensSaleLines(gross, bank);
    const [s] = await tx<{ id: number }[]>`INSERT INTO optic_lens_subs (company_id, customer, deliveries, gross, net, vat, sold_on) VALUES (${actor.companyId}, ${customer}, ${deliveries}, ${gross}, ${r.net}, ${r.vat}, ${d}) RETURNING id`;
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `Linsabonnemang ${deliveries} leveranser: ${customer}`, lines: fromSigned(r.lines), sourceType: 'optic_lens_sub', sourceId: s.id });
    await tx`UPDATE optic_lens_subs SET voucher_id = ${v.id} WHERE id = ${s.id}`;
    await auditBy(tx, actor, 'create', 'optic_lens_sub', s.id, { deliveries, gross });
    return r.vat;
  });
}

export async function deliver(actor: Actor, id: number, input: Record<string, unknown>) {
  const d = past(input, 'date', 'Datum');
  return sql.begin(async (tx) => {
    const [s] = await tx<Sub[]>`SELECT ${SUB} FROM optic_lens_subs WHERE id = ${id} AND company_id = ${actor.companyId} FOR UPDATE`;
    if (!s) throw new NotFoundError('Abonnemanget');
    if (s.delivered >= s.deliveries) throw new ConflictError('Alla leveranser är gjorda');
    if (d < s.sold_on) throw new ValidationError('Datum före köpet');
    const amount = slice(s.net, s.deliveries, s.delivered, 1);
    const lines = deliveryLines(amount);
    await ensure(tx, actor.companyId, lines);
    await createVoucher(tx, { actor, date: d, description: `Linsleverans ${s.delivered + 1}/${s.deliveries}: ${s.customer}`, lines: fromSigned(lines), sourceType: 'optic_lens_delivery', sourceId: id });
    await tx`UPDATE optic_lens_subs SET delivered = delivered + 1 WHERE id = ${id}`;
    await auditBy(tx, actor, 'deliver', 'optic_lens_sub', id, { amount });
    return amount;
  });
}

/** Att göra: glasögonbidrag som regionen inte betalat efter 30 dagar */
export async function todoCount(companyId: number) {
  const [r] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM optic_sales WHERE company_id = ${companyId} AND subsidy > 0 AND subsidy_paid_on IS NULL AND sold_on < ${addDays(today(), -SUBSIDY_WARN_DAYS)}`;
  return r.n;
}
