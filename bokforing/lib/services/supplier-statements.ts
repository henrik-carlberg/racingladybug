import 'server-only';
import { sql } from '@/lib/db';
import { NotFoundError, ValidationError } from '@/lib/errors';
import { auditBy } from '@/lib/server/audit';
import { today } from '@/lib/format';
import { parseStatement, reconcile, type OpenInvoice } from '@/lib/supplier-statement';
import type { Actor } from './actor';

/** Öppna leverantörsfakturor per datumet för saldobeskedet */
export async function openInvoices(companyId: number, supplierId: number, date: string): Promise<OpenInvoice[]> {
  return sql<OpenInvoice[]>`SELECT id, invoice_number AS number,
      (total - CASE WHEN paid_date IS NOT NULL AND paid_date <= ${date} THEN COALESCE(paid_amount, total) ELSE 0 END)::float8 AS open
    FROM supplier_invoices WHERE company_id = ${companyId} AND supplier_id = ${supplierId} AND status <> 'draft' AND invoice_date <= ${date}
      AND (total - CASE WHEN paid_date IS NOT NULL AND paid_date <= ${date} THEN COALESCE(paid_amount, total) ELSE 0 END) <> 0 ORDER BY invoice_date, id`;
}

export async function overview(companyId: number) {
  const suppliers = await sql<{ id: number; name: string; last: string | null; ok: boolean | null }[]>`SELECT s.id, s.name,
      (SELECT to_char(c.statement_date,'YYYY-MM-DD') FROM supplier_statement_checks c WHERE c.supplier_id = s.id AND c.company_id = s.company_id ORDER BY c.statement_date DESC, c.id DESC LIMIT 1) AS last,
      (SELECT c.ok FROM supplier_statement_checks c WHERE c.supplier_id = s.id AND c.company_id = s.company_id ORDER BY c.statement_date DESC, c.id DESC LIMIT 1) AS ok
    FROM suppliers s WHERE s.company_id = ${companyId} ORDER BY s.name`;
  const checks = await sql<{ id: number; supplier: string; statement_date: string; their_total: number; our_total: number; ok: boolean; result: ReturnType<typeof reconcile> }[]>`SELECT c.id, s.name AS supplier,
      to_char(c.statement_date,'YYYY-MM-DD') AS statement_date, c.their_total::float8 AS their_total, c.our_total::float8 AS our_total, c.ok, c.result
    FROM supplier_statement_checks c JOIN suppliers s ON s.id = c.supplier_id WHERE c.company_id = ${companyId} ORDER BY c.created_at DESC, c.id DESC LIMIT 20`;
  return { suppliers, checks };
}

export async function check(actor: Actor, input: Record<string, unknown>) {
  const supplierId = Number(input.supplier_id);
  const [s] = await sql`SELECT 1 FROM suppliers WHERE id = ${supplierId} AND company_id = ${actor.companyId}`;
  if (!s) throw new NotFoundError('Leverantören');
  const date = String(input.statement_date ?? '').trim() || today();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date > today()) throw new ValidationError('Ange saldobeskedets datum (inte i framtiden)');
  const rows = parseStatement(String(input.lines ?? '').slice(0, 100000));
  if (!rows.length) throw new ValidationError('Klistra in rader med fakturanummer och belopp');
  if (rows.length > 2000) throw new ValidationError('Högst 2 000 rader');
  const r = reconcile(rows, await openInvoices(actor.companyId, supplierId, date));
  const [c] = await sql<{ id: number }[]>`INSERT INTO supplier_statement_checks ${sql({ company_id: actor.companyId, supplier_id: supplierId, statement_date: date, their_total: r.theirTotal, our_total: r.ourTotal, ok: r.ok, result: sql.json(r as never), created_by: actor.userId })} RETURNING id`;
  await auditBy(sql, actor, 'check', 'supplier_statement', c.id);
  return r;
}
