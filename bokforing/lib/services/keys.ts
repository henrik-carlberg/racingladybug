import 'server-only';
import { sql } from '@/lib/db';
import { NotFoundError, ValidationError } from '@/lib/errors';
import { auditBy } from '@/lib/server/audit';
import { today } from '@/lib/format';
import type { Actor } from './actor';
import { str } from './input';

export const KIND = { key: 'Nyckel', card: 'Passerkort', code: 'Kod' } as const;

export async function overview(companyId: number) {
  const t = today();
  const items = await sql<{ id: number; kind: keyof typeof KIND; label: string; serial: string; status: string; receipt: boolean; issued_on: string | null; employee_id: number | null; holder: string | null; holder_left: boolean; note: string }[]>`
    SELECT k.id, k.kind, k.label, k.serial, k.status, k.receipt, to_char(k.issued_on,'YYYY-MM-DD') AS issued_on, k.employee_id, e.first_name || ' ' || e.last_name AS holder,
      (e.id IS NOT NULL AND (NOT e.active OR (e.employment_end IS NOT NULL AND e.employment_end < ${t}))) AS holder_left, k.note
    FROM key_items k LEFT JOIN employees e ON e.id = k.employee_id WHERE k.company_id = ${companyId} ORDER BY k.kind, k.label, k.id`;
  const emps = await sql<{ id: number; name: string }[]>`SELECT id, first_name || ' ' || last_name AS name FROM employees WHERE company_id = ${companyId} AND active ORDER BY last_name, first_name`;
  const rows = items.map((i) => ({ ...i, flags: [i.status === 'in_use' && i.holder_left && 'Ska lämnas tillbaka – innehavaren har slutat', i.status === 'in_use' && !i.receipt && 'Kvittens saknas', i.status === 'lost' && 'Borttappad – byt lås eller spärra kortet'].filter(Boolean) as string[] }));
  return { rows, employees: emps, flagged: rows.filter((r) => r.flags.length).length, out: rows.filter((r) => r.status === 'in_use').length };
}

export async function add(actor: Actor, input: Record<string, unknown>) {
  const kind = String(input.kind ?? '');
  if (!(kind in KIND)) throw new ValidationError('Välj typ');
  const [k] = await sql<{ id: number }[]>`INSERT INTO key_items ${sql({ company_id: actor.companyId, kind, label: str(input, 'label', { required: true, label: 'Benämning', max: 150 }), serial: str(input, 'serial', { max: 100 }), note: str(input, 'note', { max: 500 }), created_by: actor.userId })} RETURNING id`;
  await auditBy(sql, actor, 'add', 'key_item', k.id);
}

export async function issue(actor: Actor, id: number, input: Record<string, unknown>) {
  const employeeId = Number(input.employee_id);
  const [e] = await sql`SELECT 1 FROM employees WHERE id = ${employeeId} AND company_id = ${actor.companyId} AND active`;
  if (!e) throw new NotFoundError('Den anställda');
  const receipt = String(input.receipt ?? '') === 'on' || String(input.receipt ?? '') === '1';
  await sql.begin(async (tx) => {
    const r = await tx`UPDATE key_items SET employee_id = ${employeeId}, issued_on = ${today()}, receipt = ${receipt}, status = 'in_use' WHERE id = ${id} AND company_id = ${actor.companyId} AND status = 'in_stock' RETURNING id`;
    if (!r.length) throw new ValidationError('Bara nycklar och kort i förråd kan lämnas ut');
    await tx`INSERT INTO key_item_log (item_id, event, employee_id, at, created_by) VALUES (${id}, 'issue', ${employeeId}, ${today()}, ${actor.userId})`;
  });
  await auditBy(sql, actor, 'issue', 'key_item', id);
}

export async function setReceipt(actor: Actor, id: number) {
  const r = await sql`UPDATE key_items SET receipt = true WHERE id = ${id} AND company_id = ${actor.companyId} AND status = 'in_use' RETURNING id`;
  if (!r.length) throw new NotFoundError('Nyckeln');
}

export async function giveBack(actor: Actor, id: number, lost = false) {
  await sql.begin(async (tx) => {
    const [k] = await tx<{ employee_id: number | null }[]>`SELECT employee_id FROM key_items WHERE id = ${id} AND company_id = ${actor.companyId} AND status = 'in_use' FOR UPDATE`;
    if (!k) throw new ValidationError('Nyckeln är inte utlämnad');
    await tx`UPDATE key_items SET status = ${lost ? 'lost' : 'in_stock'}, employee_id = ${lost ? k.employee_id : null}, issued_on = CASE WHEN ${lost} THEN issued_on ELSE NULL END, receipt = false WHERE id = ${id}`;
    await tx`INSERT INTO key_item_log (item_id, event, employee_id, at, created_by) VALUES (${id}, ${lost ? 'lost' : 'return'}, ${k.employee_id}, ${today()}, ${actor.userId})`;
  });
  await auditBy(sql, actor, lost ? 'lost' : 'return', 'key_item', id);
}
