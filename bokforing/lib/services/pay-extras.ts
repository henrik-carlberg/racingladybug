import 'server-only';
import { sql, type Tx } from '@/lib/db';
import { ConflictError, ValidationError } from '@/lib/errors';
import type { PayItem } from '@/lib/payroll';
import { recomputeSlip } from '@/lib/server/payroll';

export type ExtraKind = 'parental' | 'wellness' | 'gift' | 'meal' | 'housing' | 'staffbuy' | 'health' | 'parking' | 'charging' | 'taxi';
export const EXTRA_KINDS: ExtraKind[] = ['parental', 'wellness', 'gift', 'meal', 'housing', 'staffbuy', 'health', 'parking', 'charging', 'taxi'];
const KINDS = EXTRA_KINDS;

/** Lägger en rad på den anställdas lönespec i en lönekörning som inte är bokförd och noterar den */
/** once: raden får bara läggas en gång. cap: totalt högst detta belopp för referensen (beloppet blir det som återstår). also: fler rader som läggs samtidigt (t.ex. nettolöneavdrag). */
export async function addExtraToRun(companyId: number, x: { kind: ExtraKind; ref: string; employeeId: number; runId: number; item: PayItem; once?: boolean; cap?: number; also?: PayItem[] }) {
  if (x.item.amount <= 0) throw new ValidationError('Inget belopp att lägga på lönen');
  return sql.begin(async (tx) => {
    // Lås per referens så att dubbelklick eller samtidiga anrop (även mot olika lönekörningar) inte lägger raden två gånger
    await tx`SELECT pg_advisory_xact_lock(hashtext(${`pay_extra:${companyId}:${x.kind}:${x.ref}`}))`;
    const [r] = await tx<{ status: string }[]>`SELECT status FROM payroll_runs WHERE id = ${x.runId} AND company_id = ${companyId} FOR UPDATE`;
    if (!r || r.status !== 'draft') throw new ConflictError('Välj en lönekörning som inte är bokförd');
    const [slip] = await tx<{ id: number; items: PayItem[] }[]>`SELECT id, items FROM payslips WHERE run_id = ${x.runId} AND employee_id = ${x.employeeId} FOR UPDATE`;
    if (!slip) throw new ValidationError('Den anställda finns inte med i lönekörningen');
    if (x.once) {
      const dup = await tx`SELECT 1 FROM pay_extra_payouts WHERE company_id = ${companyId} AND kind = ${x.kind} AND ref = ${x.ref}`;
      if (dup.length) throw new ConflictError('Raden är redan lagd på en lönekörning');
    }
    let amount = x.item.amount;
    if (x.cap != null) {
      const [{ s }] = await tx<{ s: number }[]>`SELECT COALESCE(sum(amount), 0)::float8 AS s FROM pay_extra_payouts WHERE company_id = ${companyId} AND kind = ${x.kind} AND ref = ${x.ref}`;
      amount = Math.min(amount, x.cap - s);
      if (amount <= 0) throw new ConflictError('Raden är redan lagd på lönen');
    }
    await tx`UPDATE payslips SET items = ${tx.json([...slip.items, { ...x.item, amount, code: x.kind }, ...(x.also ?? []).map((i) => ({ ...i, code: x.kind }))] as never)} WHERE id = ${slip.id}`;
    await recomputeSlip(tx, slip.id);
    await tx`INSERT INTO pay_extra_payouts (company_id, employee_id, run_id, kind, ref, amount) VALUES (${companyId}, ${x.employeeId}, ${x.runId}, ${x.kind}, ${x.ref}, ${amount})`;
    return amount;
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
