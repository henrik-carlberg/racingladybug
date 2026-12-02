import 'server-only';
import { sql } from '@/lib/db';
import { NotFoundError, ValidationError } from '@/lib/errors';
import { auditBy } from '@/lib/server/audit';
import { openingBalances } from '@/lib/server/ledger';
import { formatAmount } from '@/lib/money';
import { addDays, today } from '@/lib/format';
import { allocate, deferralText, shortfall, type Bill, type Priority } from '@/lib/payment-priority';
import type { Actor } from './actor';
import { taxAccountForecast } from './tax-planning';

export async function overview(companyId: number, horizon = 30) {
  const t = today(), end = addDays(t, horizon);
  const bal = await openingBalances(companyId, addDays(t, 1));
  const cash = [...bal].filter(([n]) => n >= 1900 && n <= 1999).reduce((a, [, v]) => a + Number(v), 0);
  const inflowRows = await sql<{ due: string; open: number }[]>`SELECT to_char(due_date,'YYYY-MM-DD') AS due, (total - paid_amount - COALESCE(written_off_amount, 0))::float8 AS open FROM invoices
    WHERE company_id = ${companyId} AND status = 'booked' AND total > paid_amount AND due_date <= ${end} ORDER BY due_date`;
  const inflows = inflowRows.reduce((a, r) => a + r.open, 0);
  const nextInflow = inflowRows.find((r) => r.due > t)?.due ?? (inflowRows.length ? addDays(t, 7) : null);
  const sup = await sql<{ id: number; supplier_id: number; supplier: string; email: string; number: string; open: number; due: string; priority: Priority; deferral: string | null }[]>`
    SELECT i.id, s.id AS supplier_id, s.name AS supplier, s.email, i.invoice_number AS number, (i.total - i.paid_amount)::float8 AS open, to_char(i.due_date,'YYYY-MM-DD') AS due, s.payment_priority AS priority,
      (SELECT d.status || ':' || to_char(d.proposed_due,'YYYY-MM-DD') FROM payment_deferrals d WHERE d.supplier_invoice_id = i.id ORDER BY d.id DESC LIMIT 1) AS deferral
    FROM supplier_invoices i JOIN suppliers s ON s.id = i.supplier_id WHERE i.company_id = ${companyId} AND i.status IN ('booked', 'approved') AND i.total > i.paid_amount AND i.due_date <= ${end}`;
  const bills: (Bill & { invoiceId?: number; supplierId?: number; email?: string; number?: string; deferral?: string | null })[] = sup.map((r) => ({ id: `s${r.id}`, kind: 'supplier', name: r.supplier, amount: r.open, due: r.due, priority: r.priority, overdue: r.due < t, invoiceId: r.id, supplierId: r.supplier_id, email: r.email, number: r.number, deferral: r.deferral }));
  const tax = await taxAccountForecast(companyId).catch(() => null);
  for (const e of tax?.rows ?? []) if (e.amount < 0 && e.date <= end) bills.push({ id: `t${e.date}${e.text}`, kind: 'tax', name: e.text, amount: -e.amount, due: e.date, priority: 'critical', overdue: false });
  const [run] = await sql<{ day: number; net: number }[]>`SELECT EXTRACT(DAY FROM r.payment_date)::int AS day, SUM(p.net_pay)::float8 AS net FROM payroll_runs r JOIN payslips p ON p.run_id = r.id
    WHERE r.company_id = ${companyId} AND r.status = 'booked' GROUP BY r.id, r.payment_date ORDER BY r.payment_date DESC LIMIT 1`;
  if (run?.net) {
    const d = new Date(t + 'T12:00:00Z'); d.setUTCDate(Math.min(run.day, 28)); if (d.toISOString().slice(0, 10) < t) d.setUTCMonth(d.getUTCMonth() + 1);
    const pay = d.toISOString().slice(0, 10);
    if (pay <= end) bills.push({ id: `l${pay}`, kind: 'salary', name: 'Nettolöner', amount: run.net, due: pay, priority: 'critical', overdue: false });
  }
  const total = bills.reduce((a, b) => a + b.amount, 0);
  const plan = allocate(cash + inflows, bills, nextInflow).map((p) => ({ ...p, ...bills.find((b) => b.id === p.id)! , pay: p.pay, postponeTo: p.postponeTo, leftAfter: p.leftAfter }));
  const suppliers = await sql<{ id: number; name: string; priority: Priority }[]>`SELECT DISTINCT s.id, s.name, s.payment_priority AS priority FROM suppliers s JOIN supplier_invoices i ON i.supplier_id = s.id
    WHERE s.company_id = ${companyId} AND i.status IN ('booked', 'approved') AND i.total > i.paid_amount ORDER BY s.name`;
  const [co] = await sql<{ name: string }[]>`SELECT name FROM companies WHERE id = ${companyId}`;
  const postponed = plan.filter((p) => !p.pay && p.kind === 'supplier');
  const letters = [...new Set(postponed.map((p) => p.supplierId!))].map((sid) => {
    const items = postponed.filter((p) => p.supplierId === sid);
    return { supplierId: sid, supplier: items[0].name, email: items[0].email ?? '', invoiceIds: items.map((i) => i.invoiceId!), proposed: items[0].postponeTo ?? addDays(t, 14),
      text: deferralText({ company: co.name, supplier: items[0].name, invoices: items.map((i) => ({ number: i.number!, amount: formatAmount(i.amount), due: i.due })), proposed: items[0].postponeTo ?? addDays(t, 14) }) };
  });
  const deferrals = await sql<{ id: number; supplier: string; number: string; original_due: string; proposed_due: string; status: string }[]>`SELECT d.id, s.name AS supplier, i.invoice_number AS number, to_char(d.original_due,'YYYY-MM-DD') AS original_due, to_char(d.proposed_due,'YYYY-MM-DD') AS proposed_due, d.status
    FROM payment_deferrals d JOIN supplier_invoices i ON i.id = d.supplier_invoice_id JOIN suppliers s ON s.id = i.supplier_id WHERE d.company_id = ${companyId} ORDER BY d.id DESC LIMIT 30`;
  return { horizon, cash, inflows, total, gap: shortfall({ cash, inflows, bills: total }), nextInflow, plan, suppliers, letters, deferrals };
}

export async function setPriority(actor: Actor, supplierId: number, priority: string) {
  if (!['critical', 'normal', 'low'].includes(priority)) throw new ValidationError('Ogiltig prioritet');
  const r = await sql`UPDATE suppliers SET payment_priority = ${priority} WHERE id = ${supplierId} AND company_id = ${actor.companyId} RETURNING id`;
  if (!r.length) throw new NotFoundError('Leverantören');
}

/** Registrerar att anstånd har begärts för leverantörens fakturor till ett föreslaget datum */
export async function requestDeferral(actor: Actor, input: Record<string, unknown>) {
  const proposed = String(input.proposed ?? '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(proposed)) throw new ValidationError('Ange föreslaget datum');
  const ids = String(input.invoice_ids ?? '').split(',').map(Number).filter((n) => Number.isInteger(n) && n > 0);
  if (!ids.length) throw new ValidationError('Inga fakturor');
  const rows = await sql<{ id: number; due: string }[]>`SELECT id, to_char(due_date,'YYYY-MM-DD') AS due FROM supplier_invoices WHERE company_id = ${actor.companyId} AND id IN ${sql(ids)} AND status IN ('booked', 'approved')`;
  if (rows.length !== ids.length) throw new NotFoundError('Leverantörsfakturan');
  for (const r of rows) await sql`INSERT INTO payment_deferrals ${sql({ company_id: actor.companyId, supplier_invoice_id: r.id, original_due: r.due, proposed_due: proposed, created_by: actor.userId })}`;
  await auditBy(sql, actor, 'request', 'payment_deferral', 0, { ids, proposed });
  return rows.length;
}

/** Leverantören har svarat: vid ja flyttas förfallodagen */
export async function answer(actor: Actor, id: number, agreed: boolean) {
  await sql.begin(async (tx) => {
    const [d] = await tx<{ supplier_invoice_id: number; proposed_due: string }[]>`SELECT supplier_invoice_id, to_char(proposed_due,'YYYY-MM-DD') AS proposed_due FROM payment_deferrals WHERE id = ${id} AND company_id = ${actor.companyId} AND status = 'requested' FOR UPDATE`;
    if (!d) throw new NotFoundError('Förfrågan');
    await tx`UPDATE payment_deferrals SET status = ${agreed ? 'agreed' : 'declined'} WHERE id = ${id}`;
    if (agreed) await tx`UPDATE supplier_invoices SET due_date = ${d.proposed_due} WHERE id = ${d.supplier_invoice_id} AND company_id = ${actor.companyId} AND status IN ('booked', 'approved')`;
    await auditBy(tx, actor, agreed ? 'agreed' : 'declined', 'payment_deferral', id, { invoice: d.supplier_invoice_id, newDue: agreed ? d.proposed_due : null });
  });
}
