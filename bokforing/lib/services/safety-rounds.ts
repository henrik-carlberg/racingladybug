import 'server-only';
import { sql } from '@/lib/db';
import { NotFoundError, ValidationError } from '@/lib/errors';
import { auditBy } from '@/lib/server/audit';
import { today } from '@/lib/format';
import { ROUND_CHECKLIST, nextDue } from '@/lib/safety-rounds';
import type { Actor } from './actor';
import { str } from './input';

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export async function overview(companyId: number) {
  const t = today(), year = t.slice(0, 4);
  const rounds = await sql<{ id: number; area: string; frequency_months: number; next_due: string; last_done: string | null; last_findings: number | null }[]>`SELECT r.id, r.area, r.frequency_months,
      to_char(r.next_due,'YYYY-MM-DD') AS next_due, (SELECT to_char(max(x.done_on),'YYYY-MM-DD') FROM safety_round_runs x WHERE x.round_id = r.id) AS last_done,
      (SELECT x.findings FROM safety_round_runs x WHERE x.round_id = r.id ORDER BY x.done_on DESC, x.id DESC LIMIT 1) AS last_findings
    FROM safety_rounds r WHERE r.company_id = ${companyId} ORDER BY r.next_due, r.area`;
  const runs = await sql<{ id: number; area: string; done_on: string; findings: number; notes: string }[]>`SELECT x.id, r.area, to_char(x.done_on,'YYYY-MM-DD') AS done_on, x.findings, x.notes
    FROM safety_round_runs x JOIN safety_rounds r ON r.id = x.round_id WHERE r.company_id = ${companyId} ORDER BY x.done_on DESC, x.id DESC LIMIT 20`;
  const [{ held, actions }] = await sql<{ held: number; actions: number }[]>`SELECT
      (SELECT count(*)::int FROM safety_round_runs x JOIN safety_rounds r ON r.id = x.round_id WHERE r.company_id = ${companyId} AND to_char(x.done_on,'YYYY') = ${year}) AS held,
      (SELECT count(*)::int FROM work_risks WHERE company_id = ${companyId} AND done_on IS NULL AND due_date IS NOT NULL AND due_date < ${t}) AS actions`;
  return { rounds: rounds.map((r) => ({ ...r, overdue: r.next_due < t })), runs, year, heldThisYear: held, overdueActions: actions, overdue: rounds.filter((r) => r.next_due < t).length };
}

/** Försenade ronder och åtgärder i handlingsplanen (för att göra-listan) */
export async function todoCount(companyId: number) { const o = await overview(companyId); return o.overdue + o.overdueActions; }

export async function addRound(actor: Actor, input: Record<string, unknown>) {
  const months = Number(input.frequency_months ?? 12);
  if (!Number.isInteger(months) || months < 1 || months > 60) throw new ValidationError('Ange intervallet i månader (1–60)');
  const first = String(input.next_due ?? '').trim() || today();
  if (!DATE.test(first)) throw new ValidationError('Ogiltigt datum');
  const [r] = await sql<{ id: number }[]>`INSERT INTO safety_rounds ${sql({ company_id: actor.companyId, area: str(input, 'area', { required: true, label: 'Område', max: 150 }), frequency_months: months, next_due: first, created_by: actor.userId })}
    ON CONFLICT (company_id, area) DO UPDATE SET frequency_months = EXCLUDED.frequency_months, next_due = EXCLUDED.next_due RETURNING id`;
  await auditBy(sql, actor, 'add', 'safety_round', r.id);
}

/** Genomförd rond: varje brist med åtgärd blir en punkt i handlingsplanen */
export async function complete(actor: Actor, roundId: number, input: Record<string, unknown>) {
  const doneOn = String(input.done_on ?? '').trim() || today();
  if (!DATE.test(doneOn) || doneOn > today()) throw new ValidationError('Ange datum för ronden (inte i framtiden)');
  const results = ROUND_CHECKLIST.map((c) => {
    const ok = String(input[`ok_${c.key}`] ?? 'ok') !== 'fault';
    return { key: c.key, label: c.label, ok, comment: str(input, `comment_${c.key}`, { max: 500 }), measure: str(input, `measure_${c.key}`, { max: 500 }), owner: str(input, `owner_${c.key}`, { max: 150 }), due: String(input[`due_${c.key}`] ?? '').trim() };
  });
  for (const r of results) if (!r.ok && r.due && !DATE.test(r.due)) throw new ValidationError('Ogiltigt datum för åtgärd');
  const faults = results.filter((r) => !r.ok);
  if (faults.some((f) => !f.comment)) throw new ValidationError('Beskriv bristen för varje punkt som inte är i ordning');
  await sql.begin(async (tx) => {
    const [round] = await tx<{ area: string; frequency_months: number }[]>`SELECT area, frequency_months FROM safety_rounds WHERE id = ${roundId} AND company_id = ${actor.companyId} FOR UPDATE`;
    if (!round) throw new NotFoundError('Ronden');
    await tx`INSERT INTO safety_round_runs ${tx({ round_id: roundId, done_on: doneOn, results: tx.json(results as never), findings: faults.length, notes: str(input, 'notes', { max: 2000 }), done_by: actor.userId })}`;
    for (const f of faults) await tx`INSERT INTO work_risks ${tx({ company_id: actor.companyId, area: `${round.area} (skyddsrond ${doneOn})`, hazard: `${f.label.split(':')[0]}: ${f.comment}`, probability: 3, consequence: 3, measure: f.measure, owner: f.owner, due_date: f.due || null, created_by: actor.userId })}`;
    await tx`UPDATE safety_rounds SET next_due = ${nextDue(doneOn, round.frequency_months)} WHERE id = ${roundId}`;
  });
  await auditBy(sql, actor, 'complete', 'safety_round', roundId);
}
