import 'server-only';
import { sql } from '@/lib/db';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors';
import { auditBy } from '@/lib/server/audit';
import { createVoucher } from '@/lib/server/ledger';
import { fromSigned } from '@/lib/ledger-lines';
import { parseAmount } from '@/lib/money';
import { today } from '@/lib/format';
import { GREEN_ACCOUNT, GREEN_MAX_PER_YEAR, GREEN_RATES, greenReduction, requestDeadline, validPnr, type GreenCategory } from '@/lib/green-tech';
import { date, int, str } from './input';
import type { Actor } from './actor';

const pnrNorm = (p: string) => p.replace(/\D/g, '');

async function used(db: typeof sql, companyId: number, pnr: string, year: number, exceptId = 0) {
  const [r] = await db<{ s: number }[]>`SELECT COALESCE(SUM(reduction), 0)::float8 AS s FROM green_tech_jobs
    WHERE company_id = ${companyId} AND buyer_pnr = ${pnr} AND EXTRACT(YEAR FROM installed_on) = ${year} AND id <> ${exceptId}`;
  return r.s;
}

export async function overview(companyId: number) {
  const jobs = await sql<{ id: number; invoice_id: number; number: number; customer: string; invoice_total: number; buyer_name: string; buyer_pnr: string; category: GreenCategory; property: string;
    installed_on: string; cost: number; reduction: number; paid_on: string | null; requested_on: string | null; voucher_id: number | null; received_on: string | null; received_voucher_id: number | null }[]>`
    SELECT g.id, g.invoice_id, i.invoice_number AS number, c.name AS customer, i.total::float8 AS invoice_total, g.buyer_name, g.buyer_pnr, g.category, g.property,
      to_char(g.installed_on,'YYYY-MM-DD') AS installed_on, g.cost::float8 AS cost, g.reduction::float8 AS reduction, to_char(COALESCE(g.paid_on, i.paid_date),'YYYY-MM-DD') AS paid_on,
      to_char(g.requested_on,'YYYY-MM-DD') AS requested_on, g.voucher_id, to_char(g.received_on,'YYYY-MM-DD') AS received_on, g.received_voucher_id
    FROM green_tech_jobs g JOIN invoices i ON i.id = g.invoice_id JOIN customers c ON c.id = i.customer_id WHERE g.company_id = ${companyId} ORDER BY g.installed_on DESC, g.id DESC`;
  const invoices = await sql<{ id: number; number: number; customer: string; total: number }[]>`
    SELECT i.id, i.invoice_number AS number, c.name AS customer, i.total::float8 AS total FROM invoices i JOIN customers c ON c.id = i.customer_id
    WHERE i.company_id = ${companyId} AND i.status = 'booked' AND i.reduction_status IS NULL AND i.credit_of_id IS NULL AND i.total > 0 AND i.paid_amount = 0 AND i.voucher_id IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM green_tech_jobs g WHERE g.invoice_id = i.id) ORDER BY i.invoice_number DESC LIMIT 200`;
  const t = today();
  const rows = jobs.map((j) => {
    const deadline = j.paid_on ? requestDeadline(j.paid_on) : null;
    const state = j.received_on ? 'received' : j.requested_on ? 'requested' : j.paid_on ? 'to_request' : 'unpaid';
    return { ...j, label: GREEN_RATES[j.category].label, deadline, state, late: state === 'to_request' && !!deadline && deadline < t, customerPart: j.invoice_total - j.reduction };
  });
  const toRequest = rows.filter((r) => r.state === 'to_request');
  return { rows, invoices: [...invoices], toRequest: toRequest.reduce((a, r) => a + r.reduction, 0), late: rows.filter((r) => r.late).length, max: GREEN_MAX_PER_YEAR };
}

/** Registrerar grön teknik på en bokförd faktura: avdraget flyttas från kundfordran till fordran på Skatteverket */
export async function register(actor: Actor, input: Record<string, unknown>) {
  const invoiceId = int(input, 'invoice_id', 'Faktura');
  const category = str(input, 'category') as GreenCategory;
  if (!(category in GREEN_RATES)) throw new ValidationError('Välj typ av installation');
  const buyerName = str(input, 'buyer_name', { required: true, label: 'Köparens namn', max: 200 });
  const pnr = pnrNorm(str(input, 'buyer_pnr', { required: true, label: 'Personnummer' }));
  if (!validPnr(pnr)) throw new ValidationError('Ange köparens personnummer med 12 siffror (ÅÅÅÅMMDDNNNN)');
  const installedOn = date(input, 'installed_on', 'Installationsdatum');
  const cost = parseAmount(str(input, 'cost'));
  if (cost == null || cost <= 0) throw new ValidationError('Ange kostnaden för arbete och material inkl. moms');
  return sql.begin(async (tx) => {
    await tx`SELECT pg_advisory_xact_lock(hashtext(${`green:${actor.companyId}:${pnr}`}))`;
    const [inv] = await tx<{ number: number; total: number; paid: number; status: string; reduction_status: string | null; voucher_id: number | null; customer: string }[]>`
      SELECT i.invoice_number AS number, i.total::float8 AS total, i.paid_amount::float8 AS paid, i.status, i.reduction_status, i.voucher_id, c.name AS customer FROM invoices i JOIN customers c ON c.id = i.customer_id
      WHERE i.id = ${invoiceId} AND i.company_id = ${actor.companyId} FOR UPDATE OF i`;
    if (!inv) throw new NotFoundError('Fakturan');
    if (inv.status !== 'booked') throw new ConflictError('Fakturan ska vara bokförd och obetald');
    if (inv.reduction_status) throw new ConflictError('Fakturan har redan ROT/RUT-avdrag – samma arbete kan inte ge båda');
    if (!inv.voucher_id) throw new ConflictError('Fakturan är inte bokförd som kundfordran (kontantmetoden) – grön teknik kräver faktureringsmetoden');
    if (inv.paid > 0) throw new ConflictError('Fakturan är redan delbetald');
    if (cost > inv.total) throw new ValidationError('Kostnaden kan inte vara större än fakturans belopp');
    const { reduction, capped } = greenReduction(category, cost, await used(tx as unknown as typeof sql, actor.companyId, pnr, Number(installedOn.slice(0, 4))));
    if (reduction <= 0) throw new ValidationError('Köparen har redan utnyttjat årets tak på 50 000 kr');
    await tx`INSERT INTO accounts (company_id, number, name) VALUES (${actor.companyId}, ${GREEN_ACCOUNT}, 'Fordran skattereduktion') ON CONFLICT DO NOTHING`;
    const [g] = await tx<{ id: number }[]>`INSERT INTO green_tech_jobs (company_id, invoice_id, buyer_name, buyer_pnr, category, property, installed_on, cost, reduction)
      VALUES (${actor.companyId}, ${invoiceId}, ${buyerName}, ${pnr}, ${category}, ${str(input, 'property', { max: 200 })}, ${installedOn}, ${cost}, ${reduction}) RETURNING id`;
    const v = await createVoucher(tx, { actor, date: installedOn > today() ? today() : installedOn, description: `Grön teknik faktura ${inv.number}, ${inv.customer} – skattereduktion`,
      lines: fromSigned([{ account: GREEN_ACCOUNT, amount: reduction }, { account: 1510, amount: -reduction }]), sourceType: 'green_tech', sourceId: g.id });
    await tx`UPDATE green_tech_jobs SET voucher_id = ${v.id} WHERE id = ${g.id}`;
    // Avdraget är reglerat mot Skatteverket – kunden betalar resten
    await tx`UPDATE invoices SET paid_amount = paid_amount + ${reduction} WHERE id = ${invoiceId}`;
    await auditBy(tx, actor, 'create', 'green_tech_job', g.id, { invoice: invoiceId, reduction, capped });
    return { reduction, capped };
  });
}

export async function markPaid(actor: Actor, id: number, input: Record<string, unknown>) {
  const d = date(input, 'paid_on', 'Betaldatum');
  const r = await sql`UPDATE green_tech_jobs SET paid_on = ${d} WHERE id = ${id} AND company_id = ${actor.companyId} AND requested_on IS NULL RETURNING id`;
  if (!r.length) throw new NotFoundError('Installationen');
  await auditBy(sql, actor, 'paid', 'green_tech_job', id, { date: d });
}

export async function markRequested(actor: Actor, id: number, input: Record<string, unknown>) {
  const d = date(input, 'requested_on', 'Ansökningsdatum');
  const r = await sql`UPDATE green_tech_jobs g SET requested_on = ${d} FROM invoices i WHERE i.id = g.invoice_id AND g.id = ${id} AND g.company_id = ${actor.companyId}
    AND COALESCE(g.paid_on, i.paid_date) IS NOT NULL AND g.requested_on IS NULL RETURNING g.id`;
  if (!r.length) throw new ConflictError('Markera först att kunden har betalat sin del');
  await auditBy(sql, actor, 'request', 'green_tech_job', id, { date: d });
}

/** Skatteverket har betalat ut: fordran nollas mot skattekontot eller bank */
export async function markReceived(actor: Actor, id: number, input: Record<string, unknown>) {
  const d = date(input, 'received_on', 'Utbetalningsdatum');
  const account = int(input, 'account', 'Konto');
  if (account !== 1630 && !(account >= 1900 && account <= 1999)) throw new ValidationError('Välj skattekontot (1630) eller ett bankkonto');
  return sql.begin(async (tx) => {
    const [g] = await tx<{ reduction: number; requested_on: string | null; received_on: string | null; buyer_name: string }[]>`
      SELECT reduction::float8 AS reduction, requested_on, received_on, buyer_name FROM green_tech_jobs WHERE id = ${id} AND company_id = ${actor.companyId} FOR UPDATE`;
    if (!g) throw new NotFoundError('Installationen');
    if (!g.requested_on) throw new ConflictError('Markera först att utbetalning är begärd');
    if (g.received_on) throw new ConflictError('Utbetalningen är redan bokförd');
    const v = await createVoucher(tx, { actor, date: d, description: `Grön teknik – utbetalning från Skatteverket (${g.buyer_name})`,
      lines: fromSigned([{ account, amount: g.reduction }, { account: GREEN_ACCOUNT, amount: -g.reduction }]), sourceType: 'green_tech', sourceId: id });
    await tx`UPDATE green_tech_jobs SET received_on = ${d}, received_voucher_id = ${v.id} WHERE id = ${id}`;
    await auditBy(tx, actor, 'received', 'green_tech_job', id, { voucher: v.id });
  });
}

export async function lateCount(companyId: number) {
  const [r] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM green_tech_jobs g JOIN invoices i ON i.id = g.invoice_id
    WHERE g.company_id = ${companyId} AND COALESCE(g.paid_on, i.paid_date) IS NOT NULL AND g.requested_on IS NULL
    AND (make_date(EXTRACT(YEAR FROM COALESCE(g.paid_on, i.paid_date))::int + 1, 1, 31) - current_date) <= 14`;
  return r.n;
}
