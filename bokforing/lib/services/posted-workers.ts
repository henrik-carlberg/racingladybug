import 'server-only';
import { sql } from '@/lib/db';
import { NotFoundError, ValidationError } from '@/lib/errors';
import { auditBy } from '@/lib/server/audit';
import { today } from '@/lib/format';
import { a1Status, fullMonths, socialSecurity, taxRule, type Assignment } from '@/lib/posted-workers';
import { bool, date, int, optInt, str } from './input';
import type { Actor } from './actor';

type Row = { id: number; employee_id: number; employee: string; kind: 'posted' | 'cross_border'; country: string; start_on: string; end_on: string; days_abroad: number; days_in_sweden: number;
  taxed_abroad: boolean; foreign_employer_pe: boolean; a1_from: string | null; a1_to: string | null; a1_reference: string; note: string };

const toA = (r: Row): Assignment => ({ kind: r.kind, country: r.country, start: r.start_on, end: r.end_on, daysInSweden: r.days_in_sweden, taxedAbroad: r.taxed_abroad, peAbroad: r.foreign_employer_pe,
  daysAbroad12m: r.days_abroad, a1From: r.a1_from, a1To: r.a1_to });

async function rows(companyId: number, where = sql``) {
  return sql<Row[]>`SELECT p.id, p.employee_id, e.first_name || ' ' || e.last_name AS employee, p.kind, p.country, to_char(p.start_on,'YYYY-MM-DD') AS start_on, to_char(p.end_on,'YYYY-MM-DD') AS end_on,
      p.days_abroad, p.days_in_sweden, p.taxed_abroad, p.foreign_employer_pe, to_char(p.a1_from,'YYYY-MM-DD') AS a1_from, to_char(p.a1_to,'YYYY-MM-DD') AS a1_to, p.a1_reference, p.note
    FROM posted_assignments p JOIN employees e ON e.id = p.employee_id WHERE p.company_id = ${companyId} ${where} ORDER BY p.end_on DESC, p.id DESC`;
}

export async function overview(companyId: number) {
  const t = today();
  const [list, emps] = await Promise.all([rows(companyId),
    sql<{ id: number; name: string }[]>`SELECT id, first_name || ' ' || last_name AS name FROM employees WHERE company_id = ${companyId} AND active ORDER BY last_name, first_name`]);
  const out = list.map((r) => { const a = toA(r); return { ...r, months: fullMonths(r.start_on, r.end_on), social: socialSecurity(a), tax: taxRule(a), a1: a1Status(a, t), active: r.end_on >= t }; });
  return { rows: out, employees: [...emps], attention: out.filter((r) => ['missing', 'expired', 'expires_soon'].includes(r.a1)).length };
}

function parse(input: Record<string, unknown>) {
  const kind = str(input, 'kind') === 'cross_border' ? 'cross_border' : 'posted';
  const country = str(input, 'country').toUpperCase();
  if (!/^[A-Z]{2}$/.test(country) || country === 'SE') throw new ValidationError('Ange arbetslandet med landskod (två bokstäver)');
  const start = date(input, 'start_on', 'Från'), end = date(input, 'end_on', 'Till');
  if (end < start) throw new ValidationError('Slutdatum före startdatum');
  const a1From = date(input, 'a1_from', 'A1 från', false) || null, a1To = date(input, 'a1_to', 'A1 till', false) || null;
  if (a1From && a1To && a1To < a1From) throw new ValidationError('A1-intygets slutdatum är före startdatum');
  const days = optInt(input, 'days_abroad', 'Dagar i arbetslandet') ?? 0, inSe = optInt(input, 'days_in_sweden', 'Dagar i Sverige') ?? 0;
  if (days < 0 || days > 366 || inSe < 0 || inSe > 3660) throw new ValidationError('Ogiltigt antal dagar');
  return { kind, country, start, end, a1From, a1To, days, inSe, taxed: bool(input, 'taxed_abroad'), pe: bool(input, 'foreign_employer_pe'),
    ref: str(input, 'a1_reference', { max: 100 }), note: str(input, 'note', { max: 1000 }) };
}

export async function add(actor: Actor, input: Record<string, unknown>) {
  const employeeId = int(input, 'employee_id', 'Anställd');
  const [e] = await sql`SELECT 1 FROM employees WHERE id = ${employeeId} AND company_id = ${actor.companyId}`;
  if (!e) throw new NotFoundError('Den anställda');
  const p = parse(input);
  const [r] = await sql<{ id: number }[]>`INSERT INTO posted_assignments (company_id, employee_id, kind, country, start_on, end_on, days_abroad, days_in_sweden, taxed_abroad, foreign_employer_pe, a1_from, a1_to, a1_reference, note)
    VALUES (${actor.companyId}, ${employeeId}, ${p.kind}, ${p.country}, ${p.start}, ${p.end}, ${p.days}, ${p.inSe}, ${p.taxed}, ${p.pe}, ${p.a1From}, ${p.a1To}, ${p.ref}, ${p.note}) RETURNING id`;
  await auditBy(sql, actor, 'create', 'posted_assignment', r.id, { country: p.country });
  return r.id;
}

export async function update(actor: Actor, id: number, input: Record<string, unknown>) {
  const p = parse(input);
  const r = await sql`UPDATE posted_assignments SET kind = ${p.kind}, country = ${p.country}, start_on = ${p.start}, end_on = ${p.end}, days_abroad = ${p.days}, days_in_sweden = ${p.inSe},
    taxed_abroad = ${p.taxed}, foreign_employer_pe = ${p.pe}, a1_from = ${p.a1From}, a1_to = ${p.a1To}, a1_reference = ${p.ref}, note = ${p.note}
    WHERE id = ${id} AND company_id = ${actor.companyId} RETURNING id`;
  if (!r.length) throw new NotFoundError('Utsändningen');
  await auditBy(sql, actor, 'update', 'posted_assignment', id, { country: p.country });
}

/** Antal pågående eller kommande utsändningar där A1-intyget saknas, gått ut eller snart går ut */
export async function todoCount(companyId: number) {
  const t = today();
  const list = await rows(companyId, sql`AND p.end_on >= ${t}`);
  return list.filter((r) => ['missing', 'expired', 'expires_soon'].includes(a1Status(toA(r), t))).length;
}
