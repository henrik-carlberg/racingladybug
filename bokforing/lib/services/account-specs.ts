import 'server-only';
import { sql } from '@/lib/db';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors';
import { auditBy } from '@/lib/server/audit';
import { openingBalances } from '@/lib/server/ledger';
import { parseAmount } from '@/lib/money';
import { status, type SpecStatus } from '@/lib/account-specs';
import type { Actor } from './actor';
import { str } from './input';

const PERIOD = /^\d{4}-(0[1-9]|1[0-2])$/;
const lastDay = (p: string) => { const [y, m] = p.split('-').map(Number); return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10); };
const nextDay = (p: string) => { const [y, m] = p.split('-').map(Number); return new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10); };
export const prevPeriodOf = (p: string) => { const [y, m] = p.split('-').map(Number); const t = y * 12 + m - 2; return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`; };
const check = (p: string) => { if (!PERIOD.test(p)) throw new ValidationError('Ogiltig månad'); return p; };

/** Saldot vid månadens slut per balanskonto */
async function balances(companyId: number, period: string) {
  const b = await openingBalances(companyId, nextDay(period));
  return new Map([...b].filter(([n]) => n >= 1000 && n <= 2999).map(([n, v]) => [n, Number(v)]));
}

export async function overview(companyId: number, period: string) {
  check(period);
  const bal = await balances(companyId, period);
  const required = new Set((await sql<{ account: number }[]>`SELECT account FROM account_spec_accounts WHERE company_id = ${companyId}`).map((r) => r.account));
  const specs = await sql<{ id: number; account: number; note: string; balance: number | null; prepared_at: string | null; reviewed_at: string | null; preparer: string | null; reviewer: string | null }[]>`
    SELECT s.id, s.account, s.note, s.balance::float8 AS balance, to_char(s.prepared_at,'YYYY-MM-DD') AS prepared_at, to_char(s.reviewed_at,'YYYY-MM-DD') AS reviewed_at, p.name AS preparer, r.name AS reviewer
    FROM account_specs s LEFT JOIN users p ON p.id = s.prepared_by LEFT JOIN users r ON r.id = s.reviewed_by WHERE s.company_id = ${companyId} AND s.period = ${period}`;
  const lines = specs.length ? await sql<{ spec_id: number; id: number; description: string; reference: string; amount: number }[]>`SELECT spec_id, id, description, reference, amount::float8 AS amount FROM account_spec_lines WHERE company_id = ${companyId} AND spec_id IN ${sql(specs.map((s) => s.id))} ORDER BY position` : [];
  const names = new Map((await sql<{ number: number; name: string }[]>`SELECT number, name FROM accounts WHERE company_id = ${companyId} AND number BETWEEN 1000 AND 2999`).map((a) => [a.number, a.name]));
  const accounts = [...new Set([...bal.keys(), ...required, ...specs.map((s) => s.account)])].filter((n) => (bal.get(n) ?? 0) !== 0 || required.has(n) || specs.some((s) => s.account === n)).sort((a, b) => a - b);
  const rows = accounts.map((n) => {
    const s = specs.find((x) => x.account === n) ?? null;
    const own = s ? lines.filter((l) => l.spec_id === s.id) : [];
    const balance = bal.get(n) ?? 0;
    const st = status({ exists: !!s, lines: own.map((l) => l.amount), balance, preparedAt: s?.prepared_at ?? null, reviewedAt: s?.reviewed_at ?? null, signedBalance: s?.balance ?? null });
    return { account: n, name: names.get(n) ?? '', balance, required: required.has(n), spec: s, lines: own, ...st };
  });
  const req = rows.filter((r) => r.required);
  return { period, rows, required: req.length, open: req.filter((r) => r.status !== 'reviewed').length };
}

/** Kontrollen i månadsbokslutet: alla valda konton ska vara specificerade och granskade */
export async function closeCheck(companyId: number, period: string) {
  const o = await overview(companyId, period);
  return { required: o.required, open: o.open, accounts: o.rows.filter((r) => r.required && r.status !== 'reviewed').map((r) => r.account) };
}

export async function setRequired(actor: Actor, account: number, on: boolean) {
  if (!Number.isInteger(account) || account < 1000 || account > 2999) throw new ValidationError('Välj ett balanskonto');
  if (on) await sql`INSERT INTO account_spec_accounts (company_id, account) VALUES (${actor.companyId}, ${account}) ON CONFLICT DO NOTHING`;
  else await sql`DELETE FROM account_spec_accounts WHERE company_id = ${actor.companyId} AND account = ${account}`;
  await auditBy(sql, actor, on ? 'spec_required' : 'spec_not_required', 'account_spec', account);
}

async function specFor(tx: typeof sql, actor: Actor, account: number, period: string) {
  await tx`INSERT INTO account_specs (company_id, account, period) VALUES (${actor.companyId}, ${account}, ${period}) ON CONFLICT DO NOTHING`;
  const [s] = await tx<{ id: number }[]>`SELECT id FROM account_specs WHERE company_id = ${actor.companyId} AND account = ${account} AND period = ${period} FOR UPDATE`;
  return s.id;
}

/** Sparar specifikationsraderna (ersätter tidigare); en ändring nollställer signaturerna */
export async function saveLines(actor: Actor, account: number, period: string, input: Record<string, unknown>) {
  check(period);
  if (!Number.isInteger(account) || account < 1000 || account > 2999) throw new ValidationError('Välj ett balanskonto');
  const rows: { description: string; reference: string; amount: number }[] = [];
  for (let i = 0; i < 30; i++) {
    const d = String(input[`d_${i}`] ?? '').trim(), a = String(input[`a_${i}`] ?? '').trim();
    if (!d && !a) continue;
    const amount = parseAmount(a.replace('−', '-'));
    if (!d || amount == null) throw new ValidationError(`Rad ${i + 1}: ange text och belopp`);
    rows.push({ description: d.slice(0, 300), reference: String(input[`r_${i}`] ?? '').trim().slice(0, 200), amount });
  }
  await sql.begin(async (tx) => {
    const id = await specFor(tx as never, actor, account, period);
    await tx`DELETE FROM account_spec_lines WHERE spec_id = ${id}`;
    for (let i = 0; i < rows.length; i++) await tx`INSERT INTO account_spec_lines ${tx({ spec_id: id, company_id: actor.companyId, position: i + 1, ...rows[i] })}`;
    await tx`UPDATE account_specs SET note = ${str(input, 'note', { max: 1000 })}, prepared_by = NULL, prepared_at = NULL, reviewed_by = NULL, reviewed_at = NULL, balance = NULL WHERE id = ${id}`;
  });
  await auditBy(sql, actor, 'spec_lines', 'account_spec', account, { period, lines: rows.length });
}

/** Kopierar förra månadens rader som utgångspunkt */
export async function copyPrevious(actor: Actor, account: number, period: string) {
  check(period);
  const prev = prevPeriodOf(period);
  const lines = await sql<{ description: string; reference: string; amount: number }[]>`SELECT l.description, l.reference, l.amount::float8 AS amount FROM account_spec_lines l JOIN account_specs s ON s.id = l.spec_id
    WHERE s.company_id = ${actor.companyId} AND s.account = ${account} AND s.period = ${prev} ORDER BY l.position`;
  if (!lines.length) throw new NotFoundError(`Specifikation för ${prev}`);
  const input: Record<string, unknown> = {};
  lines.forEach((l, i) => { input[`d_${i}`] = l.description; input[`r_${i}`] = l.reference; input[`a_${i}`] = String(l.amount / 100); });
  await saveLines(actor, account, period, input);
}

async function current(actor: Actor, account: number, period: string) {
  const o = await overview(actor.companyId, period);
  const r = o.rows.find((x) => x.account === account);
  if (!r?.spec) throw new NotFoundError('Specifikationen');
  return r;
}

/** Upprättare signerar: specifikationen ska stämma med saldot */
export async function prepare(actor: Actor, account: number, period: string) {
  const r = await current(actor, account, period);
  if (r.diff !== 0) throw new ConflictError(`Specifikationen avviker från saldot med ${(r.diff / 100).toLocaleString('sv-SE')} kr`);
  await sql`UPDATE account_specs SET prepared_by = ${actor.userId}, prepared_at = now(), reviewed_by = NULL, reviewed_at = NULL, balance = ${r.balance} WHERE id = ${r.spec!.id} AND company_id = ${actor.companyId}`;
  await auditBy(sql, actor, 'spec_prepare', 'account_spec', account, { period });
}

/** Granskare signerar: en annan person än upprättaren */
export async function review(actor: Actor, account: number, period: string) {
  const r = await current(actor, account, period);
  if (r.status !== 'prepared') throw new ConflictError('Specifikationen ska vara upprättad och stämma med saldot');
  const [s] = await sql<{ prepared_by: number | null }[]>`SELECT prepared_by FROM account_specs WHERE id = ${r.spec!.id}`;
  const [{ n }] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM memberships WHERE company_id = ${actor.companyId} AND role IN ('owner', 'accountant')`;
  if (s.prepared_by === actor.userId && n > 1) throw new ConflictError('Granskningen ska göras av en annan person än den som upprättade specifikationen');
  await sql`UPDATE account_specs SET reviewed_by = ${actor.userId}, reviewed_at = now() WHERE id = ${r.spec!.id} AND company_id = ${actor.companyId}`;
  await auditBy(sql, actor, 'spec_review', 'account_spec', account, { period });
}
export type { SpecStatus };
