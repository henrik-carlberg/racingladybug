import 'server-only';
import { sql } from '@/lib/db';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors';
import { auditBy } from '@/lib/server/audit';
import { createVoucher } from '@/lib/server/ledger';
import { fromSigned } from '@/lib/ledger-lines';
import { parseAmount } from '@/lib/money';
import { today } from '@/lib/format';
import { EXPENSE_ACCOUNT, FEE_ACCOUNT, FEE_DEBT, PAYEE_LABELS, TAX_DEBT, artistTax, reportDue, type PayeeKind } from '@/lib/artist-tax';
import { bool, date, int, str } from './input';
import type { Actor } from './actor';

export async function overview(companyId: number) {
  const [payees, payments] = await Promise.all([
    sql<{ id: number; name: string; kind: PayeeKind; country: string; birth_date: string | null; address: string; tin: string }[]>`
      SELECT id, name, kind, country, to_char(birth_date,'YYYY-MM-DD') AS birth_date, address, tin FROM artist_payees WHERE company_id = ${companyId} ORDER BY name`,
    sql<{ id: number; payee: string; payee_kind: PayeeKind; event: string; performed_on: string; paid_on: string; fee: number; costs_paid: number; tax: number; employer_fee: number; exempt_reason: string;
      has_a1: boolean; period: string; voucher_id: number | null; reported_on: string | null }[]>`
      SELECT p.id, a.name AS payee, a.kind AS payee_kind, p.event, to_char(p.performed_on,'YYYY-MM-DD') AS performed_on, to_char(p.paid_on,'YYYY-MM-DD') AS paid_on, p.fee::float8 AS fee,
        p.costs_paid::float8 AS costs_paid, p.tax::float8 AS tax, p.employer_fee::float8 AS employer_fee, p.exempt_reason, p.has_a1, p.period, p.voucher_id, to_char(p.reported_on,'YYYY-MM-DD') AS reported_on
      FROM artist_payments p JOIN artist_payees a ON a.id = p.payee_id WHERE p.company_id = ${companyId} ORDER BY p.paid_on DESC, p.id DESC`,
  ]);
  const t = today();
  const byPeriod = new Map<string, { period: string; tax: number; fee: number; count: number; reported: boolean; due: string }>();
  for (const p of payments) {
    const x = byPeriod.get(p.period) ?? { period: p.period, tax: 0, fee: 0, count: 0, reported: true, due: reportDue(p.period) };
    x.tax += p.tax; x.fee += p.employer_fee; x.count++; if (!p.reported_on) x.reported = false;
    byPeriod.set(p.period, x);
  }
  const periods = [...byPeriod.values()].sort((a, b) => b.period.localeCompare(a.period)).map((p) => ({ ...p, late: !p.reported && p.due < t }));
  return { payees: [...payees], payments: [...payments], periods, labels: PAYEE_LABELS };
}

export async function addPayee(actor: Actor, input: Record<string, unknown>) {
  const kind = str(input, 'kind') as PayeeKind;
  if (!(kind in PAYEE_LABELS)) throw new ValidationError('Välj typ');
  const country = str(input, 'country').toUpperCase();
  if (!/^[A-Z]{2}$/.test(country) || country === 'SE') throw new ValidationError('A-SINK gäller utomlands bosatta – ange hemlandets landskod');
  const [r] = await sql<{ id: number }[]>`INSERT INTO artist_payees (company_id, name, kind, country, birth_date, address, tin)
    VALUES (${actor.companyId}, ${str(input, 'name', { required: true, label: 'Namn', max: 200 })}, ${kind}, ${country}, ${date(input, 'birth_date', 'Födelsedatum', false) || null},
      ${str(input, 'address', { max: 300 })}, ${str(input, 'tin', { max: 40 })}) RETURNING id`;
  await auditBy(sql, actor, 'create', 'artist_payee', r.id, {});
}

/** Utbetalning: skatten dras och bokförs som skuld som redovisas i arbetsgivardeklarationen */
export async function addPayment(actor: Actor, input: Record<string, unknown>) {
  const payeeId = int(input, 'payee_id', 'Mottagare');
  const fee = parseAmount(str(input, 'fee'));
  if (fee == null || fee <= 0) throw new ValidationError('Ange ersättningen före skatt');
  const costs = parseAmount(str(input, 'costs_paid') || '0') ?? 0;
  if (costs < 0) throw new ValidationError('Ogiltiga kostnader');
  const performed = date(input, 'performed_on', 'Framträdande'), paid = date(input, 'paid_on', 'Utbetalning');
  const event = str(input, 'event', { required: true, label: 'Evenemang', max: 200 });
  const exemptReason = str(input, 'exempt_reason', { max: 300 });
  const exempt = bool(input, 'exempt');
  if (exempt && !exemptReason) throw new ValidationError('Ange varför ersättningen är undantagen (t.ex. skatteavtal)');
  const hasA1 = bool(input, 'has_a1');
  const bank = int(input, 'bank_account', 'Bankkonto');
  if (bank < 1900 || bank > 1999) throw new ValidationError('Välj ett bankkonto (19xx)');
  return sql.begin(async (tx) => {
    const [p] = await tx<{ name: string; kind: PayeeKind }[]>`SELECT name, kind FROM artist_payees WHERE id = ${payeeId} AND company_id = ${actor.companyId}`;
    if (!p) throw new NotFoundError('Mottagaren');
    const c = artistTax({ fee, kind: p.kind, exempt, hasA1 });
    for (const [n, name] of [[EXPENSE_ACCOUNT, 'Konsultarvoden'], [TAX_DEBT, 'Personalskatt'], [FEE_ACCOUNT, 'Arbetsgivaravgifter'], [FEE_DEBT, 'Avräkning lagstadgade sociala avgifter']] as const)
      await tx`INSERT INTO accounts (company_id, number, name) VALUES (${actor.companyId}, ${n}, ${name}) ON CONFLICT DO NOTHING`;
    const lines = [{ account: EXPENSE_ACCOUNT, amount: fee }, { account: bank, amount: -c.net }, ...(c.tax ? [{ account: TAX_DEBT, amount: -c.tax }] : []),
      ...(c.employerFee ? [{ account: FEE_ACCOUNT, amount: c.employerFee }, { account: FEE_DEBT, amount: -c.employerFee }] : [])];
    const [row] = await tx<{ id: number }[]>`INSERT INTO artist_payments (company_id, payee_id, event, performed_on, paid_on, fee, costs_paid, tax, exempt_reason, has_a1, employer_fee, period)
      VALUES (${actor.companyId}, ${payeeId}, ${event}, ${performed}, ${paid}, ${fee}, ${costs}, ${c.tax}, ${exempt ? exemptReason : ''}, ${hasA1}, ${c.employerFee}, ${paid.slice(0, 7)}) RETURNING id`;
    const v = await createVoucher(tx, { actor, date: paid, description: `Ersättning ${p.name}, ${event}${c.tax ? ' – A-SINK 15 %' : ''}`, lines: fromSigned(lines), sourceType: 'artist_payment', sourceId: row.id });
    await tx`UPDATE artist_payments SET voucher_id = ${v.id} WHERE id = ${row.id}`;
    await auditBy(tx, actor, 'create', 'artist_payment', row.id, { fee, tax: c.tax });
    return c;
  });
}

export async function markReported(actor: Actor, period: string, input: Record<string, unknown>) {
  if (!/^\d{4}-\d{2}$/.test(period)) throw new ValidationError('Ogiltig period');
  const d = date(input, 'reported_on', 'Datum');
  const r = await sql`UPDATE artist_payments SET reported_on = ${d} WHERE company_id = ${actor.companyId} AND period = ${period} AND reported_on IS NULL RETURNING id`;
  if (!r.length) throw new ConflictError('Perioden är redan redovisad');
  await auditBy(sql, actor, 'reported', 'artist_tax_period', actor.companyId, { period, date: d });
}

/** Perioder med A-SINK som inte är redovisade och där deklarationsdagen har passerat eller är inom en vecka */
export async function todoCount(companyId: number) {
  const rows = await sql<{ period: string }[]>`SELECT DISTINCT period FROM artist_payments WHERE company_id = ${companyId} AND reported_on IS NULL`;
  const soon = new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10);
  return rows.filter((r) => reportDue(r.period) <= soon).length;
}
