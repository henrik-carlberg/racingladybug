import 'server-only';
import { sql } from '@/lib/db';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors';
import { auditBy } from '@/lib/server/audit';
import { createVoucher } from '@/lib/server/ledger';
import { fromSigned } from '@/lib/ledger-lines';
import { parseAmount } from '@/lib/money';
import { today } from '@/lib/format';
import { ACCOUNTS, QUESTIONS, activeIn, charge, dueOn, employmentRisk, fTaxStatus, type QuestionKey } from '@/lib/chair-rental';
import { normOrg } from '@/lib/vat-group';
import { bool, date, int, str } from './input';
import type { Actor } from './actor';

type Tenant = { id: number; name: string; orgnr: string; monthly_rent: number; start_on: string; end_on: string | null; f_tax: boolean; f_tax_checked_on: string | null } & Record<QuestionKey, boolean>;

export async function overview(companyId: number, period: string) {
  const [tenants, charges] = await Promise.all([
    sql<Tenant[]>`SELECT id, name, orgnr, monthly_rent::float8 AS monthly_rent, to_char(start_on,'YYYY-MM-DD') AS start_on, to_char(end_on,'YYYY-MM-DD') AS end_on, f_tax, to_char(f_tax_checked_on,'YYYY-MM-DD') AS f_tax_checked_on,
        fixed_hours, salon_prices, salon_checkout, salon_bookings, salon_tools FROM chair_tenants WHERE company_id = ${companyId} ORDER BY name`,
    sql<{ id: number; tenant_id: number; period: string; net: number; vat: number; due_on: string; paid_on: string | null; voucher_id: number | null }[]>`
      SELECT id, tenant_id, period, net::float8 AS net, vat::float8 AS vat, to_char(due_on,'YYYY-MM-DD') AS due_on, to_char(paid_on,'YYYY-MM-DD') AS paid_on, voucher_id
      FROM chair_charges WHERE company_id = ${companyId} ORDER BY period DESC, id DESC`,
  ]);
  const t = today();
  const rows = tenants.map((x) => ({ ...x, risk: employmentRisk(x), fTaxStatus: fTaxStatus({ fTax: x.f_tax, checkedOn: x.f_tax_checked_on }, t),
    active: activeIn({ startOn: x.start_on, endOn: x.end_on }, period), charged: charges.some((c) => c.tenant_id === x.id && c.period === period) }));
  const ch = charges.map((c) => ({ ...c, tenant: tenants.find((x) => x.id === c.tenant_id)?.name ?? '', overdue: !c.paid_on && c.due_on < t }));
  return { tenants: rows, charges: ch, toCharge: rows.filter((r) => r.active && !r.charged).length, overdue: ch.filter((c) => c.overdue) };
}

function answers(input: Record<string, unknown>) { return Object.fromEntries(QUESTIONS.map((q) => [q.key, bool(input, q.key)])) as Record<QuestionKey, boolean>; }

export async function addTenant(actor: Actor, input: Record<string, unknown>) {
  const name = str(input, 'name', { required: true, label: 'Stolhyresgäst', max: 200 });
  const orgnr = normOrg(str(input, 'orgnr', { required: true, label: 'Organisations- eller personnummer', max: 20 }));
  if (!/^\d{10}$/.test(orgnr)) throw new ValidationError('Organisations- eller personnumret ska ha tio siffror');
  const rent = parseAmount(str(input, 'monthly_rent'));
  if (rent == null || rent <= 0) throw new ValidationError('Ange månadshyran exkl. moms');
  const start = date(input, 'start_on', 'Från');
  const fTax = bool(input, 'f_tax');
  const a = answers(input);
  const [r] = await sql<{ id: number }[]>`INSERT INTO chair_tenants (company_id, name, orgnr, monthly_rent, start_on, f_tax, f_tax_checked_on, fixed_hours, salon_prices, salon_checkout, salon_bookings, salon_tools)
    VALUES (${actor.companyId}, ${name}, ${orgnr}, ${rent}, ${start}, ${fTax}, ${fTax ? today() : null}, ${a.fixed_hours}, ${a.salon_prices}, ${a.salon_checkout}, ${a.salon_bookings}, ${a.salon_tools}) RETURNING id`;
  await auditBy(sql, actor, 'create', 'chair_tenant', r.id, { orgnr, rent, fTax });
  return { risk: employmentRisk(a), fTax };
}

export async function update(actor: Actor, id: number, input: Record<string, unknown>) {
  const a = answers(input), fTax = bool(input, 'f_tax');
  const end = date(input, 'end_on', 'Slutar', false) || null;
  const r = await sql`UPDATE chair_tenants SET f_tax = ${fTax}, f_tax_checked_on = CASE WHEN ${fTax} THEN ${today()}::date ELSE NULL END, end_on = ${end},
      fixed_hours = ${a.fixed_hours}, salon_prices = ${a.salon_prices}, salon_checkout = ${a.salon_checkout}, salon_bookings = ${a.salon_bookings}, salon_tools = ${a.salon_tools}
    WHERE id = ${id} AND company_id = ${actor.companyId} AND (${end}::date IS NULL OR ${end}::date >= start_on) RETURNING id`;
  if (!r.length) throw new NotFoundError('Stolhyresgästen (eller så är slutdatumet före starten)');
  await auditBy(sql, actor, 'update', 'chair_tenant', id, { fTax, end });
  return { risk: employmentRisk(a) };
}

/** Debitera månadens stolhyra för alla aktiva hyresgäster som inte redan debiterats */
export async function chargeMonth(actor: Actor, period: string) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) throw new ValidationError('Ogiltig månad');
  return sql.begin(async (tx) => {
    await tx`SELECT pg_advisory_xact_lock(hashtext(${`chair:${actor.companyId}:${period}`}))`;
    const tenants = await tx<{ id: number; name: string; monthly_rent: number; start_on: string; end_on: string | null }[]>`
      SELECT t.id, t.name, t.monthly_rent::float8 AS monthly_rent, to_char(t.start_on,'YYYY-MM-DD') AS start_on, to_char(t.end_on,'YYYY-MM-DD') AS end_on FROM chair_tenants t
      WHERE t.company_id = ${actor.companyId} AND NOT EXISTS (SELECT 1 FROM chair_charges c WHERE c.tenant_id = t.id AND c.period = ${period})`;
    const due = tenants.filter((t) => activeIn({ startOn: t.start_on, endOn: t.end_on }, period));
    if (!due.length) throw new ConflictError('Alla aktiva stolhyresgäster är redan debiterade för månaden');
    for (const [n, name] of [[ACCOUNTS.receivable, 'Kundfordringar'], [ACCOUNTS.income, 'Försäljning tjänster inom Sverige, 25 % moms'], [ACCOUNTS.vat, 'Utgående moms 25 %']] as const)
      await tx`INSERT INTO accounts (company_id, number, name) VALUES (${actor.companyId}, ${n}, ${name}) ON CONFLICT DO NOTHING`;
    let total = 0;
    for (const t of due) {
      const c = charge(t.monthly_rent);
      const [row] = await tx<{ id: number }[]>`INSERT INTO chair_charges (company_id, tenant_id, period, net, vat, due_on) VALUES (${actor.companyId}, ${t.id}, ${period}, ${c.net}, ${c.vat}, ${dueOn(period)}) RETURNING id`;
      const v = await createVoucher(tx, { actor, date: `${period}-01`, description: `Stolhyra ${period} ${t.name}`, lines: fromSigned([{ account: ACCOUNTS.receivable, amount: c.total }, { account: ACCOUNTS.income, amount: -c.net }, { account: ACCOUNTS.vat, amount: -c.vat }]), sourceType: 'chair_charge', sourceId: row.id });
      await tx`UPDATE chair_charges SET voucher_id = ${v.id} WHERE id = ${row.id}`;
      total += c.total;
    }
    await auditBy(tx, actor, 'charge', 'chair_rental', actor.companyId, { period, count: due.length });
    return { count: due.length, total };
  });
}

export async function markPaid(actor: Actor, id: number, input: Record<string, unknown>) {
  const d = date(input, 'paid_on', 'Betald');
  const bank = int(input, 'bank_account', 'Bankkonto');
  if (bank < 1900 || bank > 1999) throw new ValidationError('Välj ett bankkonto (19xx)');
  await sql.begin(async (tx) => {
    const [c] = await tx<{ net: number; vat: number; paid_on: string | null; period: string; name: string }[]>`SELECT c.net::float8 AS net, c.vat::float8 AS vat, c.paid_on, c.period, t.name
      FROM chair_charges c JOIN chair_tenants t ON t.id = c.tenant_id WHERE c.id = ${id} AND c.company_id = ${actor.companyId} FOR UPDATE OF c`;
    if (!c) throw new NotFoundError('Debiteringen');
    if (c.paid_on) throw new ConflictError('Hyran är redan betald');
    const v = await createVoucher(tx, { actor, date: d, description: `Betald stolhyra ${c.period} ${c.name}`, lines: fromSigned([{ account: bank, amount: c.net + c.vat }, { account: ACCOUNTS.receivable, amount: -(c.net + c.vat) }]), sourceType: 'chair_payment', sourceId: id });
    await tx`UPDATE chair_charges SET paid_on = ${d}, payment_voucher_id = ${v.id} WHERE id = ${id}`;
    await auditBy(tx, actor, 'paid', 'chair_charge', id, {});
  });
}

/** Att göra: förfallen stolhyra och hyresgäster utan kontrollerad F-skatt */
export async function todoCount(companyId: number) {
  const t = today();
  const [[{ a }], [{ b }]] = await Promise.all([
    sql<{ a: number }[]>`SELECT count(*)::int AS a FROM chair_charges WHERE company_id = ${companyId} AND paid_on IS NULL AND due_on < ${t}::date`,
    sql<{ b: number }[]>`SELECT count(*)::int AS b FROM chair_tenants WHERE company_id = ${companyId} AND (end_on IS NULL OR end_on >= ${t}::date)
      AND (NOT f_tax OR f_tax_checked_on IS NULL OR f_tax_checked_on < ${t}::date - 365)`,
  ]);
  return a + b;
}
