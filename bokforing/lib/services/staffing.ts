import 'server-only';
import { sql, type Tx } from '@/lib/db';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors';
import { auditBy } from '@/lib/server/audit';
import { createVoucher } from '@/lib/server/ledger';
import { fromSigned } from '@/lib/ledger-lines';
import { parseAmount } from '@/lib/money';
import { today } from '@/lib/format';
import { bool, date, int, optInt, str } from './input';
import type { Actor } from './actor';
import { ACCOUNTS, activeIn, invoiceLines, margin, utilization, workHours } from '@/lib/staffing';

const monthOk = (m: string) => /^\d{4}-(0[1-9]|1[0-2])$/.test(m);
const amount = (input: Record<string, unknown>, k: string, label: string, min = 1) => { const v = parseAmount(str(input, k)); if (v == null || v < min) throw new ValidationError(`Ange ${label}`); return v; };

export async function overview(companyId: number, month: string) {
  if (!monthOk(month)) throw new ValidationError('Ogiltig månad');
  const [assignments, hours, employees, customers] = await Promise.all([
    sql<{ id: number; employee_id: number; employee: string; customer_id: number; customer: string; hourly_rate: number; hourly_cost: number; construction: boolean; start_on: string; end_on: string | null }[]>`
      SELECT a.id, a.employee_id, e.first_name || ' ' || e.last_name AS employee, a.customer_id, c.name AS customer, a.hourly_rate::float8 AS hourly_rate, a.hourly_cost::float8 AS hourly_cost, a.construction,
        to_char(a.start_on,'YYYY-MM-DD') AS start_on, to_char(a.end_on,'YYYY-MM-DD') AS end_on
      FROM staff_assignments a JOIN employees e ON e.id = a.employee_id JOIN customers c ON c.id = a.customer_id WHERE a.company_id = ${companyId} ORDER BY e.last_name, c.name`,
    sql<{ id: number; assignment_id: number; period: string; hours: number; net: number | null; vat: number | null; invoiced_on: string | null; voucher_id: number | null }[]>`
      SELECT id, assignment_id, period, hours::float8 AS hours, net::float8 AS net, vat::float8 AS vat, to_char(invoiced_on,'YYYY-MM-DD') AS invoiced_on, voucher_id
      FROM staff_hours WHERE company_id = ${companyId} ORDER BY period DESC`,
    sql<{ id: number; name: string }[]>`SELECT id, first_name || ' ' || last_name AS name FROM employees WHERE company_id = ${companyId} AND active ORDER BY last_name, first_name`,
    sql<{ id: number; name: string }[]>`SELECT id, name FROM customers WHERE company_id = ${companyId} ORDER BY name`,
  ]);
  const rows = assignments.map((a) => {
    const h = hours.find((x) => x.assignment_id === a.id && x.period === month) ?? null;
    return { ...a, active: activeIn({ startOn: a.start_on, endOn: a.end_on }, month), hours: h, ...margin({ rate: a.hourly_rate, cost: a.hourly_cost, hours: h?.hours ?? 0 }) };
  });
  const byEmp = new Map<number, { employee_id: number; name: string; hours: number }>();
  for (const r of rows) if (r.hours) { const e = byEmp.get(r.employee_id) ?? { employee_id: r.employee_id, name: r.employee, hours: 0 }; e.hours += r.hours.hours; byEmp.set(r.employee_id, e); }
  const thisMonth = today().slice(0, 7);
  const uninvoiced = hours.filter((h) => !h.invoiced_on).map((h) => { const a = assignments.find((x) => x.id === h.assignment_id)!; return { ...h, employee: a.employee, customer: a.customer, late: h.period < thisMonth }; });
  const total = rows.reduce((s, r) => ({ revenue: s.revenue + r.revenue, cost: s.cost + r.cost, contribution: s.contribution + r.contribution }), { revenue: 0, cost: 0, contribution: 0 });
  return { assignments: rows, employees: [...employees], customers: [...customers], utilization: [...byEmp.values()].map((e) => ({ ...e, pct: utilization(e.hours, month) })), available: workHours(month), uninvoiced, total };
}

export async function addAssignment(actor: Actor, input: Record<string, unknown>) {
  const employeeId = int(input, 'employee_id', 'Konsult'), customerId = int(input, 'customer_id', 'Kund');
  const rate = amount(input, 'hourly_rate', 'timpriset'), cost = amount(input, 'hourly_cost', 'lönekostnaden per timme', 0);
  const start = date(input, 'start_on', 'Från'), end = date(input, 'end_on', 'Till', false) || null;
  if (end && end < start) throw new ValidationError('Slutdatum före startdatum');
  await sql.begin(async (tx) => {
    const [e] = await tx`SELECT 1 FROM employees WHERE id = ${employeeId} AND company_id = ${actor.companyId}`;
    if (!e) throw new NotFoundError('Konsulten');
    const [c] = await tx`SELECT 1 FROM customers WHERE id = ${customerId} AND company_id = ${actor.companyId}`;
    if (!c) throw new NotFoundError('Kunden');
    const [r] = await tx<{ id: number }[]>`INSERT INTO staff_assignments (company_id, employee_id, customer_id, hourly_rate, hourly_cost, construction, start_on, end_on)
      VALUES (${actor.companyId}, ${employeeId}, ${customerId}, ${rate}, ${cost}, ${bool(input, 'construction')}, ${start}, ${end}) RETURNING id`;
    await auditBy(tx, actor, 'create', 'staff_assignment', r.id, { rate, cost });
  });
  return margin({ rate, cost, hours: 1 }).pct;
}

export async function reportHours(actor: Actor, assignmentId: number, input: Record<string, unknown>) {
  const period = str(input, 'period');
  if (!monthOk(period)) throw new ValidationError('Ogiltig månad');
  const hours = Number(str(input, 'hours').replace(',', '.'));
  if (!Number.isFinite(hours) || hours <= 0 || hours > 744 || Math.round(hours * 100) !== hours * 100) throw new ValidationError('Ange timmar (högst två decimaler)');
  await sql.begin(async (tx) => {
    const [a] = await tx<{ start_on: string; end_on: string | null }[]>`SELECT to_char(start_on,'YYYY-MM-DD') AS start_on, to_char(end_on,'YYYY-MM-DD') AS end_on FROM staff_assignments WHERE id = ${assignmentId} AND company_id = ${actor.companyId} FOR UPDATE`;
    if (!a) throw new NotFoundError('Uppdraget');
    if (!activeIn({ startOn: a.start_on, endOn: a.end_on }, period)) throw new ValidationError('Uppdraget pågår inte den månaden');
    const r = await tx`INSERT INTO staff_hours (company_id, assignment_id, period, hours) VALUES (${actor.companyId}, ${assignmentId}, ${period}, ${hours})
      ON CONFLICT (assignment_id, period) DO UPDATE SET hours = EXCLUDED.hours WHERE staff_hours.invoiced_on IS NULL RETURNING id`;
    if (!r.length) throw new ConflictError('Månaden är redan fakturerad');
    await auditBy(tx, actor, 'hours', 'staff_assignment', assignmentId, { period, hours });
  });
}

const ensure = async (tx: Tx, companyId: number, list: [number, string][]) => { for (const [n, name] of list) await tx`INSERT INTO accounts (company_id, number, name) VALUES (${companyId}, ${n}, ${name}) ON CONFLICT DO NOTHING`; };

export async function invoice(actor: Actor, hoursId: number, input: Record<string, unknown>) {
  const d = date(input, 'date', 'Fakturadatum');
  return sql.begin(async (tx) => {
    const [h] = await tx<{ period: string; hours: number; invoiced_on: string | null; hourly_rate: number; construction: boolean; employee: string; customer: string }[]>`
      SELECT h.period, h.hours::float8 AS hours, h.invoiced_on, a.hourly_rate::float8 AS hourly_rate, a.construction, e.first_name || ' ' || e.last_name AS employee, c.name AS customer
      FROM staff_hours h JOIN staff_assignments a ON a.id = h.assignment_id JOIN employees e ON e.id = a.employee_id JOIN customers c ON c.id = a.customer_id
      WHERE h.id = ${hoursId} AND h.company_id = ${actor.companyId} FOR UPDATE OF h`;
    if (!h) throw new NotFoundError('Timrapporten');
    if (h.invoiced_on) throw new ConflictError('Månaden är redan fakturerad');
    const r = invoiceLines(Math.round(h.hourly_rate * h.hours), h.construction);
    await ensure(tx, actor.companyId, [[ACCOUNTS.receivable, 'Kundfordringar'], [ACCOUNTS.income, 'Försäljning tjänster inom Sverige, 25 % moms'], [ACCOUNTS.construction, 'Försäljning byggtjänster, omvänd skattskyldighet'], [ACCOUNTS.vat, 'Utgående moms 25 %']]);
    const v = await createVoucher(tx, { actor, date: d, description: `Personaluthyrning ${h.period} ${h.employee} till ${h.customer}${h.construction ? ' (omvänd skattskyldighet)' : ''}`, lines: fromSigned(r.lines), sourceType: 'staff_hours', sourceId: hoursId });
    await tx`UPDATE staff_hours SET net = ${r.net}, vat = ${r.vat}, invoiced_on = ${d}, voucher_id = ${v.id} WHERE id = ${hoursId}`;
    await auditBy(tx, actor, 'invoice', 'staff_hours', hoursId, { net: r.net, vat: r.vat });
    return { net: r.net, vat: r.vat, construction: h.construction };
  });
}

/** Att göra: rapporterade timmar från tidigare månader som inte fakturerats */
export async function todoCount(companyId: number) {
  const [{ n }] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM staff_hours WHERE company_id = ${companyId} AND invoiced_on IS NULL AND period < ${today().slice(0, 7)}`;
  return n;
}
