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
import { monthEndOf } from '@/lib/garden';
import { normalizeOrgNumber } from '@/lib/validate';
import { fTaxStatus } from '@/lib/chair-rental';
import { ACCOUNTS, chairLines, countLines, dayLines, noShowLines, prevMonth, purchaseLines, tipsToPayrollLines } from '@/lib/salon';

const NAMES: Record<number, string> = { [ACCOUNTS.services]: 'Frisörtjänster, 25 % moms', [ACCOUNTS.products]: 'Försäljning hårvårdsprodukter, 25 % moms', [ACCOUNTS.noShow]: 'Avgift uteblivet besök (ej moms)',
  [ACCOUNTS.chair]: 'Stolhyra', [ACCOUNTS.tips]: 'Dricks att redovisa i lön', [ACCOUNTS.salary]: 'Löner till kollektivanställda', [ACCOUNTS.stock]: 'Lager hårvårdsprodukter', [ACCOUNTS.stockChange]: 'Lagerförändring hårvårdsprodukter',
  [ACCOUNTS.purchases]: 'Inköp hårvårdsprodukter', [ACCOUNTS.vat25]: 'Utgående moms 25 %', [ACCOUNTS.inVat]: 'Ingående moms', [ACCOUNTS.receivable]: 'Kundfordringar' };
const ensure = async (tx: Tx, companyId: number, lines: { account: number }[]) => { for (const l of lines) if (NAMES[l.account]) await tx`INSERT INTO accounts (company_id, number, name) VALUES (${companyId}, ${l.account}, ${NAMES[l.account]}) ON CONFLICT DO NOTHING`; };
const bankOf = (input: Record<string, unknown>) => { const b = int(input, 'bank_account', 'Bankkonto'); if (b < 1900 || b > 1999) throw new ValidationError('Välj ett bankkonto (19xx)'); return b; };
const amt = (input: Record<string, unknown>, k: string, label: string, required = true) => { const s = str(input, k); if (!s) { if (required) throw new ValidationError(`Ange ${label}`); return 0; } const a = parseAmount(s); if (a == null || a < 0 || (required && a === 0)) throw new ValidationError(`Ogiltigt belopp: ${label}`); return a; };
const past = (input: Record<string, unknown>, k: string, label: string) => { const d = date(input, k, label); if (d > today()) throw new ValidationError('Datum framåt i tiden'); return d; };
const ym = (d: string) => d.slice(0, 7);
const monthOf = (input: Record<string, unknown>) => { const m = str(input, 'month', { required: true, label: 'Månad', max: 7 }); if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(m)) throw new ValidationError('Ange månaden som ÅÅÅÅ-MM'); return m; };
async function openTips(db: Tx | typeof sql, companyId: number) {
  const [r] = await db<{ t: number }[]>`SELECT ((SELECT coalesce(sum(tips),0) FROM sl_days WHERE company_id = ${companyId}) - (SELECT coalesce(sum(amount),0) FROM sl_tips_payroll WHERE company_id = ${companyId}))::float8 AS t`;
  return r.t;
}
type Chair = { id: number; tenant: string; orgnr: string; net: number; start_on: string; end_on: string | null; f_tax_checked_on: string | null };

export async function overview(companyId: number) {
  const t = today(), last = prevMonth(t);
  const [days, noShows, counts, chairs, invoiced, tips, tipMonths] = await Promise.all([
    sql<{ id: number; day: string; services: number; products: number; tips: number }[]>`SELECT id, to_char(day,'YYYY-MM-DD') AS day, services::float8 AS services, products::float8 AS products, tips::float8 AS tips FROM sl_days
      WHERE company_id = ${companyId} ORDER BY day DESC LIMIT 31`,
    sql<{ id: number; customer: string; amount: number; day: string }[]>`SELECT id, customer, amount::float8 AS amount, to_char(day,'YYYY-MM-DD') AS day FROM sl_noshows WHERE company_id = ${companyId} ORDER BY day DESC, id DESC LIMIT 20`,
    sql<{ day: string; book: number; counted: number }[]>`SELECT to_char(day,'YYYY-MM-DD') AS day, book::float8 AS book, counted::float8 AS counted FROM sl_counts WHERE company_id = ${companyId} ORDER BY day DESC, id DESC LIMIT 6`,
    sql<Chair[]>`SELECT id, tenant, orgnr, net::float8 AS net, to_char(start_on,'YYYY-MM-DD') AS start_on, to_char(end_on,'YYYY-MM-DD') AS end_on, to_char(f_tax_checked_on,'YYYY-MM-DD') AS f_tax_checked_on
      FROM sl_chairs WHERE company_id = ${companyId} ORDER BY end_on NULLS FIRST, tenant`,
    sql<{ chair_id: number; period: string }[]>`SELECT chair_id, period FROM sl_chair_invoices WHERE company_id = ${companyId} AND period >= ${last}`,
    openTips(sql, companyId),
    sql<{ month: string; amount: number }[]>`SELECT month, amount::float8 AS amount FROM sl_tips_payroll WHERE company_id = ${companyId} ORDER BY month DESC LIMIT 6`,
  ]);
  const done = new Set(invoiced.map((i) => `${i.chair_id}|${i.period}`));
  return { last, days, noShows, counts, tips, tipMonths, stock: counts[0]?.counted ?? 0,
    chairs: chairs.map((c) => ({ ...c, fTax: fTaxStatus({ fTax: !!c.f_tax_checked_on, checkedOn: c.f_tax_checked_on }, t), invoicedLast: done.has(`${c.id}|${last}`), invoicedNow: done.has(`${c.id}|${ym(t)}`), active: !c.end_on || c.end_on >= t })) };
}

/** Dagskassa – en per dag */
export async function day(actor: Actor, input: Record<string, unknown>) {
  const services = amt(input, 'services', 'behandlingar', false), products = amt(input, 'products', 'produkter', false), tips = amt(input, 'tips', 'dricks', false);
  if (!services && !products && !tips) throw new ValidationError('Ange dagens försäljning'); const d = past(input, 'day', 'Datum'); const bank = bankOf(input);
  return sql.begin(async (tx) => {
    const [ins] = await tx<{ id: number }[]>`INSERT INTO sl_days (company_id, day, services, products, tips) VALUES (${actor.companyId}, ${d}, ${services}, ${products}, ${tips}) ON CONFLICT (company_id, day) DO NOTHING RETURNING id`;
    if (!ins) throw new ConflictError(`Dagskassan för ${d} är redan bokförd`);
    const r = dayLines({ services, products, tips, bank }); await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `Dagskassa frisörsalong ${d}${tips ? ' (dricks som skuld)' : ''}`, lines: fromSigned(r.lines), sourceType: 'salon_day', sourceId: ins.id });
    await tx`UPDATE sl_days SET voucher_id = ${v.id} WHERE id = ${ins.id}`;
    await auditBy(tx, actor, 'day', 'sl_day', ins.id, { services, products, tips });
    return r.vat;
  });
}

/** Dricks som lagts på lönen för en månad: skulden nollas mot lönekostnaden */
export async function tipsToPayroll(actor: Actor, input: Record<string, unknown>) {
  const month = monthOf(input); const amount = amt(input, 'amount', 'dricksen i lönen'); if (month > ym(today())) throw new ValidationError('Lönemånaden har inte börjat');
  return sql.begin(async (tx) => {
    await tx`SELECT pg_advisory_xact_lock(hashtext(${'salon_tips:' + actor.companyId}))`;
    const open = await openTips(tx, actor.companyId); if (amount > open) throw new ConflictError(`Det finns bara ${(open / 100).toFixed(2).replace('.', ',')} kr dricks att redovisa`);
    const [ins] = await tx<{ id: number }[]>`INSERT INTO sl_tips_payroll (company_id, month, amount) VALUES (${actor.companyId}, ${month}, ${amount}) ON CONFLICT (company_id, month) DO NOTHING RETURNING id`;
    if (!ins) throw new ConflictError(`Dricksen för ${month} är redan redovisad`);
    const l = tipsToPayrollLines(amount); await ensure(tx, actor.companyId, l);
    const v = await createVoucher(tx, { actor, date: monthEndOf(month) < today() ? monthEndOf(month) : today(), description: `Dricks redovisad i lönen ${month}`, lines: fromSigned(l), sourceType: 'salon_tips', sourceId: ins.id });
    await tx`UPDATE sl_tips_payroll SET voucher_id = ${v.id} WHERE id = ${ins.id}`;
    await auditBy(tx, actor, 'tips_payroll', 'sl_tips_payroll', ins.id, { month, amount });
    return amount;
  });
}

export async function noShow(actor: Actor, input: Record<string, unknown>) {
  const customer = str(input, 'customer', { required: true, label: 'Kund', max: 200 }); const amount = amt(input, 'amount', 'avgiften'); const d = past(input, 'day', 'Datum'); const bank = bankOf(input);
  return sql.begin(async (tx) => {
    const [ins] = await tx<{ id: number }[]>`INSERT INTO sl_noshows (company_id, customer, amount, day) VALUES (${actor.companyId}, ${customer}, ${amount}, ${d}) RETURNING id`;
    const r = noShowLines(amount, bank); await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `Uteblivet besök: ${customer}`, lines: fromSigned(r.lines), sourceType: 'salon_noshow', sourceId: ins.id });
    await tx`UPDATE sl_noshows SET voucher_id = ${v.id} WHERE id = ${ins.id}`;
    await auditBy(tx, actor, 'noshow', 'sl_noshow', ins.id, { amount });
    return r.vat;
  });
}

export async function purchase(actor: Actor, input: Record<string, unknown>) {
  const supplier = str(input, 'supplier', { required: true, label: 'Leverantör', max: 200 }); const gross = amt(input, 'gross', 'beloppet inklusive moms'); const d = past(input, 'day', 'Datum'); const bank = bankOf(input);
  return sql.begin(async (tx) => {
    const r = purchaseLines(gross, bank); await ensure(tx, actor.companyId, r.lines);
    await createVoucher(tx, { actor, date: d, description: `Inköp produkter: ${supplier}`, lines: fromSigned(r.lines), sourceType: 'salon_purchase', sourceId: null });
    await auditBy(tx, actor, 'purchase', 'sl_purchase', null, { gross });
    return r.vat;
  });
}

/** Inventering av produktlagret: lagret justeras från förra räkningen till räknat värde */
export async function count(actor: Actor, input: Record<string, unknown>) {
  const counted = amt(input, 'counted', 'lagervärdet', false); const d = past(input, 'day', 'Datum');
  return sql.begin(async (tx) => {
    await tx`SELECT pg_advisory_xact_lock(hashtext(${'salon_count:' + actor.companyId}))`;
    const [prev] = await tx<{ counted: number; day: string }[]>`SELECT counted::float8 AS counted, to_char(day,'YYYY-MM-DD') AS day FROM sl_counts WHERE company_id = ${actor.companyId} ORDER BY day DESC, id DESC LIMIT 1`;
    if (prev && d < prev.day) throw new ValidationError(`Senaste inventeringen är ${prev.day}`);
    const book = prev?.counted ?? 0; const l = countLines(book, counted);
    const [ins] = await tx<{ id: number }[]>`INSERT INTO sl_counts (company_id, day, book, counted) VALUES (${actor.companyId}, ${d}, ${book}, ${counted}) RETURNING id`;
    if (l.length) { await ensure(tx, actor.companyId, l);
      const v = await createVoucher(tx, { actor, date: d, description: `Inventering produktlager ${d}`, lines: fromSigned(l), sourceType: 'salon_count', sourceId: ins.id });
      await tx`UPDATE sl_counts SET voucher_id = ${v.id} WHERE id = ${ins.id}`; }
    await auditBy(tx, actor, 'count', 'sl_count', ins.id, { book, counted });
    return counted - book;
  });
}

export async function addChair(actor: Actor, input: Record<string, unknown>) {
  const tenant = str(input, 'tenant', { required: true, label: 'Hyresgäst', max: 200 }); const orgnr = normalizeOrgNumber(str(input, 'orgnr', { required: true, label: 'Organisations- eller personnummer', max: 20 }));
  if (!orgnr) throw new ValidationError('Ogiltigt organisationsnummer'); const net = amt(input, 'net', 'hyran per månad exklusive moms'); const start = date(input, 'start_on', 'Från');
  const checked = str(input, 'f_tax') === 'on' ? today() : null;
  const [ins] = await sql<{ id: number }[]>`INSERT INTO sl_chairs (company_id, tenant, orgnr, net, start_on, f_tax_checked_on) VALUES (${actor.companyId}, ${tenant}, ${orgnr}, ${net}, ${start}, ${checked}) ON CONFLICT (company_id, orgnr) DO NOTHING RETURNING id`;
  if (!ins) throw new ConflictError('Hyresgästen finns redan');
  await auditBy(sql, actor, 'add_chair', 'sl_chair', ins.id, { net, f_tax_checked: !!checked });
  return tenant;
}

export async function checkFTax(actor: Actor, id: number) {
  const [r] = await sql<{ tenant: string }[]>`UPDATE sl_chairs SET f_tax_checked_on = ${today()} WHERE id = ${id} AND company_id = ${actor.companyId} RETURNING tenant`;
  if (!r) throw new NotFoundError('Hyresgästen finns inte');
  await auditBy(sql, actor, 'f_tax_checked', 'sl_chair', id, {});
  return r.tenant;
}

/** Stolhyra för en månad – kräver kontrollerad F-skatt */
export async function invoiceChair(actor: Actor, id: number, input: Record<string, unknown>) {
  const period = monthOf({ month: input.period });
  return sql.begin(async (tx) => {
    const [c] = await tx<Chair[]>`SELECT id, tenant, orgnr, net::float8 AS net, to_char(start_on,'YYYY-MM-DD') AS start_on, to_char(end_on,'YYYY-MM-DD') AS end_on, to_char(f_tax_checked_on,'YYYY-MM-DD') AS f_tax_checked_on
      FROM sl_chairs WHERE id = ${id} AND company_id = ${actor.companyId} FOR UPDATE`;
    if (!c) throw new NotFoundError('Hyresgästen finns inte');
    if (fTaxStatus({ fTax: !!c.f_tax_checked_on, checkedOn: c.f_tax_checked_on }, today()) !== 'ok') throw new ConflictError(`Kontrollera F-skatten för ${c.tenant} innan stolhyran faktureras`);
    if (ym(c.start_on) > period || (c.end_on && ym(c.end_on) < period)) throw new ValidationError(`${c.tenant} hyr inte stol ${period}`);
    if (period > ym(today())) throw new ValidationError('Månaden har inte börjat');
    const r = chairLines(c.net);
    const [ins] = await tx<{ id: number }[]>`INSERT INTO sl_chair_invoices (company_id, chair_id, period, net) VALUES (${actor.companyId}, ${id}, ${period}, ${c.net}) ON CONFLICT (chair_id, period) DO NOTHING RETURNING id`;
    if (!ins) throw new ConflictError(`Stolhyran för ${period} är redan fakturerad`);
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: period === ym(today()) ? today() : monthEndOf(period), description: `Stolhyra ${period}: ${c.tenant}`, lines: fromSigned(r.lines), sourceType: 'salon_chair', sourceId: ins.id });
    await tx`UPDATE sl_chair_invoices SET voucher_id = ${v.id} WHERE id = ${ins.id}`;
    await auditBy(tx, actor, 'invoice_chair', 'sl_chair', id, { period, net: c.net });
    return r.gross;
  });
}

/** Att göra: aktiva stolhyresgäster utan giltig F-skattekontroll eller utan faktura för förra månaden */
export async function todoCount(companyId: number) {
  const o = await overview(companyId);
  return o.chairs.filter((c) => c.active && (c.fTax !== 'ok' || (!c.invoicedLast && c.start_on.slice(0, 7) <= o.last))).length;
}
