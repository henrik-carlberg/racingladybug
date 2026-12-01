import 'server-only';
import { sql, type Tx } from '@/lib/db';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors';
import { auditBy } from '@/lib/server/audit';
import { parseAmount, formatAmount } from '@/lib/money';
import { today } from '@/lib/format';
import { KINDS, effective, exceeds, type Delegation, type Kind, type Limit } from '@/lib/attest-limits';
import type { Actor } from './actor';

/** Stoppar attest eller betalning över användarens attesträtt */
export async function assertLimit(tx: Tx | typeof sql, actor: Actor, kind: Kind, amount: number) {
  const limits = await tx<Limit[]>`SELECT user_id, kind, max_amount::float8 AS max_amount FROM attest_limits WHERE company_id = ${actor.companyId} AND kind = ${kind}`;
  if (!limits.length) return;
  const delegations = await tx<Delegation[]>`SELECT from_user, to_user, to_char(from_date,'YYYY-MM-DD') AS from_date, to_char(to_date,'YYYY-MM-DD') AS to_date FROM attest_delegations WHERE company_id = ${actor.companyId} AND to_user = ${actor.userId}`;
  const [m] = await tx<{ role: string }[]>`SELECT role FROM memberships WHERE company_id = ${actor.companyId} AND user_id = ${actor.userId}`;
  const e = effective({ limits, delegations, userId: actor.userId, owner: m?.role === 'owner', kind, today: today() });
  if (exceeds(e.limit, amount)) throw new ConflictError(e.limit === 0 ? `Du har ingen attesträtt för ${KINDS[kind].toLowerCase()} enligt attestordningen` : `Beloppet ${formatAmount(amount)} kr överstiger din attesträtt (${formatAmount(e.limit!)} kr) enligt attestordningen`);
}

export async function overview(companyId: number) {
  const members = await sql<{ id: number; name: string; role: string }[]>`SELECT u.id, u.name, m.role FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.company_id = ${companyId} AND m.role IN ('owner', 'accountant') ORDER BY u.name`;
  const limits = await sql<Limit[]>`SELECT user_id, kind, max_amount::float8 AS max_amount FROM attest_limits WHERE company_id = ${companyId}`;
  const delegations = await sql<(Delegation & { id: number; from_name: string; to_name: string })[]>`SELECT d.id, d.from_user, d.to_user, to_char(d.from_date,'YYYY-MM-DD') AS from_date, to_char(d.to_date,'YYYY-MM-DD') AS to_date, f.name AS from_name, t.name AS to_name
    FROM attest_delegations d JOIN users f ON f.id = d.from_user JOIN users t ON t.id = d.to_user WHERE d.company_id = ${companyId} AND d.to_date >= ${today()} ORDER BY d.from_date`;
  // Vem kan attestera de högsta beloppen per typ – ensamberoende syns i kontinuitetsplanen
  const top = (Object.keys(KINDS) as Kind[]).map((k) => {
    const rows = limits.filter((l) => l.kind === k);
    if (!rows.length) return { kind: k, label: KINDS[k], configured: false, holders: [] as string[], max: null as number | null };
    const max = rows.some((r) => r.max_amount == null) ? null : Math.max(...rows.map((r) => r.max_amount ?? 0));
    const holders = rows.filter((r) => r.max_amount === max).map((r) => members.find((m) => m.id === r.user_id)?.name ?? '?');
    return { kind: k, label: KINDS[k], configured: true, holders, max };
  });
  return { members, limits, delegations, top };
}

const member = async (companyId: number, v: unknown) => {
  const [m] = await sql<{ user_id: number }[]>`SELECT user_id FROM memberships WHERE company_id = ${companyId} AND user_id = ${Number(v) || 0} AND role IN ('owner', 'accountant')`;
  if (!m) throw new ValidationError('Personen har inte tillgång till bolaget');
  return m.user_id;
};

export async function setLimit(actor: Actor, input: Record<string, unknown>) {
  const kind = String(input.kind ?? '') as Kind;
  if (!(kind in KINDS)) throw new ValidationError('Välj typ');
  const userId = await member(actor.companyId, input.user_id);
  const raw = String(input.max_amount ?? '').trim();
  if (raw === '-') {
    await sql`DELETE FROM attest_limits WHERE company_id = ${actor.companyId} AND user_id = ${userId} AND kind = ${kind}`;
  } else {
    const max = raw === '' ? null : parseAmount(raw);
    if (max !== null && (max == null || max < 0)) throw new ValidationError('Ogiltigt belopp');
    await sql`INSERT INTO attest_limits (company_id, user_id, kind, max_amount) VALUES (${actor.companyId}, ${userId}, ${kind}, ${max}) ON CONFLICT (company_id, user_id, kind) DO UPDATE SET max_amount = EXCLUDED.max_amount`;
  }
  await auditBy(sql, actor, 'limit', 'attest_limits', userId, { kind, max: raw });
}

export async function delegate(actor: Actor, input: Record<string, unknown>) {
  const from = await member(actor.companyId, input.from_user), to = await member(actor.companyId, input.to_user);
  if (from === to) throw new ValidationError('Välj en annan ersättare');
  const fd = String(input.from_date ?? ''), td = String(input.to_date ?? '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fd) || !/^\d{4}-\d{2}-\d{2}$/.test(td) || td < fd) throw new ValidationError('Ange perioden');
  const [r] = await sql<{ id: number }[]>`INSERT INTO attest_delegations ${sql({ company_id: actor.companyId, from_user: from, to_user: to, from_date: fd, to_date: td, created_by: actor.userId })} RETURNING id`;
  await auditBy(sql, actor, 'delegate', 'attest_limits', r.id, { from, to, fd, td });
}
export async function removeDelegation(actor: Actor, id: number) {
  const r = await sql`DELETE FROM attest_delegations WHERE id = ${id} AND company_id = ${actor.companyId} RETURNING id`;
  if (!r.length) throw new NotFoundError('Ersättningen');
  await auditBy(sql, actor, 'remove_delegation', 'attest_limits', id);
}
