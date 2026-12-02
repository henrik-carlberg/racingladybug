import 'server-only';
import { sql, type Tx } from '@/lib/db';
import { ConflictError, ValidationError } from '@/lib/errors';
import type { PayItem } from '@/lib/payroll';
import { recomputeSlip } from '@/lib/server/payroll';

export type ExtraKind = 'parental' | 'wellness' | 'gift';
const KINDS: ExtraKind[] = ['parental', 'wellness', 'gift'];

/** Lägger en rad på den anställdas lönespec i en lönekörning som inte är bokförd och noterar den */
export async function addExtraToRun(companyId: number, x: { kind: ExtraKind; ref: string; employeeId: number; runId: number; item: PayItem; once?: boolean }) {
  if (x.item.amount <= 0) throw new ValidationError('Inget belopp att lägga på lönen');
  return sql.begin(async (tx) => {
    const [r] = await tx<{ status: string }[]>`SELECT status FROM payroll_runs WHERE id = ${x.runId} AND company_id = ${companyId} FOR UPDATE`;
    if (!r || r.status !== 'draft') throw new ConflictError('Välj en lönekörning som inte är bokförd');
    const [slip] = await tx<{ id: number; items: PayItem[] }[]>`SELECT id, items FROM payslips WHERE run_id = ${x.runId} AND employee_id = ${x.employeeId} FOR UPDATE`;
    if (!slip) throw new ValidationError('Den anställda finns inte med i lönekörningen');
    if (x.once) {
      const dup = await tx`SELECT 1 FROM pay_extra_payouts WHERE company_id = ${companyId} AND kind = ${x.kind} AND ref = ${x.ref}`;
      if (dup.length) throw new ConflictError('Raden är redan lagd på en lönekörning');
    }
    await tx`UPDATE payslips SET items = ${tx.json([...slip.items, { ...x.item, code: x.kind }] as never)} WHERE id = ${slip.id}`;
    await recomputeSlip(tx, slip.id);
    await tx`INSERT INTO pay_extra_payouts (company_id, employee_id, run_id, kind, ref, amount) VALUES (${companyId}, ${x.employeeId}, ${x.runId}, ${x.kind}, ${x.ref}, ${x.item.amount})`;
  });
}

/** Lönespecen ändras: rader som tagits bort kan läggas på igen */
export async function syncExtras(tx: Tx, runId: number, employeeId: number, items: PayItem[] | null) {
  const gone = KINDS.filter((k) => !items || !items.some((i) => i.code === k));
  if (gone.length) await tx`DELETE FROM pay_extra_payouts WHERE run_id = ${runId} AND employee_id = ${employeeId} AND kind IN ${tx(gone)}`;
}

/** Utlagda belopp per referens */
export async function paidByRef(companyId: number, kind: ExtraKind) {
  const rows = await sql<{ ref: string; amount: number; period: string }[]>`SELECT x.ref, sum(x.amount)::float8 AS amount, max(r.period) AS period FROM pay_extra_payouts x JOIN payroll_runs r ON r.id = x.run_id
    WHERE x.company_id = ${companyId} AND x.kind = ${kind} GROUP BY x.ref`;
  return new Map(rows.map((r) => [r.ref, r]));
}

/** Lönekörningar som inte är bokförda (för val av körning) */
export async function draftRuns(companyId: number) {
  return sql<{ id: number; period: string }[]>`SELECT id, period FROM payroll_runs WHERE company_id = ${companyId} AND status = 'draft' ORDER BY period DESC LIMIT 12`;
}
