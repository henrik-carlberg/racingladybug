import 'server-only';
import { sql } from '@/lib/db';
import { NotFoundError, ValidationError } from '@/lib/errors';
import { auditBy } from '@/lib/server/audit';
import { createVoucher } from '@/lib/server/ledger';
import { fromSigned } from '@/lib/ledger-lines';
import { parseAmount } from '@/lib/money';
import { today } from '@/lib/format';
import { FREQ, linesFor, nextDate, validate, type Frequency, type TLine } from '@/lib/voucher-templates';
import { hasPermission } from '@/lib/permissions';
import type { Actor } from './actor';
import { str } from './input';

type Tpl = { id: number; name: string; description: string; mode: 'fixed' | 'percent'; lines: TLine[]; base_amount: number | null; frequency: Frequency; next_date: string | null; end_date: string | null; auto_book: boolean; active: boolean };
const COLS = sql`id, name, description, mode, lines, base_amount::float8 AS base_amount, frequency, to_char(next_date,'YYYY-MM-DD') AS next_date, to_char(end_date,'YYYY-MM-DD') AS end_date, auto_book, active`;

export async function overview(companyId: number) {
  const templates = await sql<Tpl[]>`SELECT ${COLS} FROM voucher_templates WHERE company_id = ${companyId} ORDER BY active DESC, name`;
  const runs = await sql<{ id: number; template_id: number; name: string; date: string; status: string; voucher_id: number | null; label: string | null; note: string }[]>`
    SELECT r.id, r.template_id, t.name, to_char(r.date,'YYYY-MM-DD') AS date, r.status, r.voucher_id, v.series || v.number AS label, r.note FROM voucher_template_runs r JOIN voucher_templates t ON t.id = r.template_id
    LEFT JOIN vouchers v ON v.id = r.voucher_id WHERE r.company_id = ${companyId} ORDER BY r.status = 'pending' DESC, r.date DESC, r.id DESC LIMIT 50`;
  return { templates, runs, pending: runs.filter((r) => r.status === 'pending') };
}

/** Rader från formuläret: account_N och amount_N (kr eller procent, debet + och kredit −) */
function parseLines(mode: 'fixed' | 'percent', input: Record<string, unknown>) {
  const lines: TLine[] = [];
  for (let i = 0; i < 20; i++) {
    const a = String(input[`account_${i}`] ?? '').trim(), v = String(input[`amount_${i}`] ?? '').trim();
    if (!a && !v) continue;
    const account = Number(a);
    const amount = mode === 'fixed' ? parseAmount(v) : Number(v.replace(',', '.').replace('−', '-'));
    if (!Number.isInteger(account) || amount == null || !Number.isFinite(amount) || amount === 0) throw new ValidationError(`Rad ${i + 1}: ange konto och belopp`);
    lines.push({ account, amount });
  }
  const err = validate(mode, lines);
  if (err) throw new ValidationError(err);
  return lines;
}

function schedule(input: Record<string, unknown>) {
  const frequency = String(input.frequency ?? 'none') as Frequency;
  if (!(frequency in FREQ)) throw new ValidationError('Ogiltig upprepning');
  const nd = String(input.next_date ?? ''), ed = String(input.end_date ?? '');
  if (frequency !== 'none' && !/^\d{4}-\d{2}-\d{2}$/.test(nd)) throw new ValidationError('Ange nästa datum');
  if (ed && !/^\d{4}-\d{2}-\d{2}$/.test(ed)) throw new ValidationError('Ogiltigt slutdatum');
  return { frequency, next_date: frequency === 'none' ? null : nd, end_date: ed || null, auto_book: input.auto_book === 'on' };
}

export async function create(actor: Actor, input: Record<string, unknown>) {
  const mode = input.mode === 'percent' ? 'percent' : 'fixed';
  const lines = parseLines(mode, input);
  const base = String(input.base_amount ?? '').trim() ? parseAmount(String(input.base_amount)) : null;
  const s = schedule(input);
  if (mode === 'percent' && s.frequency !== 'none' && (!base || base <= 0)) throw new ValidationError('Ange grundbelopp för en återkommande procentmall');
  const [r] = await sql<{ id: number }[]>`INSERT INTO voucher_templates ${sql({ company_id: actor.companyId, name: str(input, 'name', { required: true, label: 'Namn', max: 150 }),
    description: str(input, 'description', { required: true, label: 'Verifikationstext', max: 300 }), mode, lines: sql.json(lines), base_amount: base, ...s, created_by: actor.userId })} RETURNING id`;
  await auditBy(sql, actor, 'create', 'voucher_template', r.id);
  return r.id;
}

/** Mall från en befintlig verifikation */
export async function fromVoucher(actor: Actor, voucherId: number, name: string) {
  const [v] = await sql<{ description: string }[]>`SELECT description FROM vouchers WHERE id = ${voucherId} AND company_id = ${actor.companyId}`;
  if (!v) throw new NotFoundError('Verifikationen');
  const rows = await sql<{ account: number; amount: number }[]>`SELECT account_number AS account, SUM(debit - credit)::float8 AS amount FROM voucher_lines WHERE voucher_id = ${voucherId} GROUP BY 1 HAVING SUM(debit - credit) <> 0 ORDER BY 1`;
  const lines = rows.map((r) => ({ account: r.account, amount: r.amount }));
  const err = validate('fixed', lines); if (err) throw new ValidationError(err);
  const [r] = await sql<{ id: number }[]>`INSERT INTO voucher_templates ${sql({ company_id: actor.companyId, name: (name || v.description).slice(0, 150), description: v.description, mode: 'fixed', lines: sql.json(lines), created_by: actor.userId })} RETURNING id`;
  await auditBy(sql, actor, 'from_voucher', 'voucher_template', r.id, { voucherId });
  return r.id;
}

export async function update(actor: Actor, id: number, input: Record<string, unknown>) {
  const s = schedule(input);
  const base = String(input.base_amount ?? '').trim() ? parseAmount(String(input.base_amount)) : null;
  const [t] = await sql<{ mode: string }[]>`SELECT mode FROM voucher_templates WHERE id = ${id} AND company_id = ${actor.companyId}`;
  if (!t) throw new NotFoundError('Mallen');
  if (t.mode === 'percent' && s.frequency !== 'none' && (!base || base <= 0)) throw new ValidationError('Ange grundbelopp för en återkommande procentmall');
  await sql`UPDATE voucher_templates SET ${sql({ ...s, base_amount: base, active: input.active !== 'off' })} WHERE id = ${id} AND company_id = ${actor.companyId}`;
}

export async function remove(actor: Actor, id: number) {
  const r = await sql`DELETE FROM voucher_templates WHERE id = ${id} AND company_id = ${actor.companyId} RETURNING id`;
  if (!r.length) throw new NotFoundError('Mallen');
  await auditBy(sql, actor, 'remove', 'voucher_template', id);
}

async function book(actor: Actor, t: Tpl, date: string, base: number | null) {
  return sql.begin(async (tx) => (await createVoucher(tx, { actor, date, description: t.description, lines: fromSigned(linesFor(t.mode, t.lines, base)), sourceType: 'voucher_template', sourceId: t.id })).id);
}

/** Använd mallen nu: bokför med valfritt datum och grundbelopp */
export async function use(actor: Actor, id: number, input: Record<string, unknown>) {
  const [t] = await sql<Tpl[]>`SELECT ${COLS} FROM voucher_templates WHERE id = ${id} AND company_id = ${actor.companyId}`;
  if (!t) throw new NotFoundError('Mallen');
  const date = String(input.date ?? '') || today();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new ValidationError('Ogiltigt datum');
  const base = t.mode === 'percent' ? parseAmount(String(input.base_amount ?? '').trim()) : null;
  if (t.mode === 'percent' && (!base || base <= 0)) throw new ValidationError('Ange grundbelopp');
  const vid = await book(actor, t, date, base);
  await auditBy(sql, actor, 'use', 'voucher_template', id, { voucherId: vid });
  return vid;
}

/** Bekräfta en väntande körning (utkast) */
export async function confirmRun(actor: Actor, runId: number) {
  const [r] = await sql<{ template_id: number; date: string }[]>`SELECT template_id, to_char(date,'YYYY-MM-DD') AS date FROM voucher_template_runs WHERE id = ${runId} AND company_id = ${actor.companyId} AND status = 'pending'`;
  if (!r) throw new NotFoundError('Körningen');
  const [t] = await sql<Tpl[]>`SELECT ${COLS} FROM voucher_templates WHERE id = ${r.template_id} AND company_id = ${actor.companyId}`;
  if (!t) throw new NotFoundError('Mallen');
  return sql.begin(async (tx) => {
    const claimed = await tx`UPDATE voucher_template_runs SET status = 'booked' WHERE id = ${runId} AND company_id = ${actor.companyId} AND status = 'pending' RETURNING id`;
    if (!claimed.length) throw new NotFoundError('Körningen');
    const vid = (await createVoucher(tx, { actor, date: r.date, description: t.description, lines: fromSigned(linesFor(t.mode, t.lines, t.base_amount)), sourceType: 'voucher_template', sourceId: t.id })).id;
    await tx`UPDATE voucher_template_runs SET voucher_id = ${vid}, note = '' WHERE id = ${runId} AND company_id = ${actor.companyId}`;
    return vid;
  });
}
export async function skipRun(actor: Actor, runId: number) {
  const r = await sql`UPDATE voucher_template_runs SET status = 'skipped' WHERE id = ${runId} AND company_id = ${actor.companyId} AND status = 'pending' RETURNING id`;
  if (!r.length) throw new NotFoundError('Körningen');
}

/** Dagligt jobb: förfallna mallar blir utkast eller bokförs direkt; låst period eller fel ger ett utkast med förklaring */
export async function runDue(at = today()) {
  let n = 0;
  const due = await sql<(Tpl & { company_id: number; created_by: number | null })[]>`SELECT ${COLS}, company_id, created_by FROM voucher_templates WHERE active AND next_date IS NOT NULL AND next_date <= ${at} ORDER BY company_id, id`;
  for (const t of due) {
    // Automatisk bokföring sker i skaparens namn och bara så länge skaparen fortfarande får bokföra – annars blir det utkast
    const [m] = t.created_by == null ? [] : await sql<{ user_id: number; role: string; permissions: string[] | null }[]>`SELECT user_id, role, permissions FROM memberships WHERE company_id = ${t.company_id} AND user_id = ${t.created_by}`;
    const allowed = !!m && hasPermission(m.role, m.permissions, 'ledger');
    const actor: Actor | null = allowed ? { companyId: t.company_id, userId: m.user_id, apiKeyId: null, role: m.role as Actor['role'] } : null;
    let d = t.next_date!;
    for (let i = 0; i < 24 && d && d <= at && (!t.end_date || d <= t.end_date); i++) {
      let status: 'pending' | 'booked' = 'pending', voucherId: number | null = null, note = '';
      if (t.auto_book && actor) {
        try { voucherId = await book(actor, t, d, t.base_amount); status = 'booked'; } catch (e) { note = e instanceof Error ? e.message : 'Kunde inte bokföras'; }
      } else if (t.auto_book) note = 'Den som skapade mallen får inte längre bokföra – bekräfta själv';
      await sql`INSERT INTO voucher_template_runs ${sql({ template_id: t.id, company_id: t.company_id, date: d, status, voucher_id: voucherId, note })} ON CONFLICT (template_id, date) DO NOTHING`;
      n++;
      d = nextDate(d, t.frequency)!;
    }
    const done = !d || (t.end_date != null && d > t.end_date);
    await sql`UPDATE voucher_templates SET next_date = ${done ? null : d}, active = ${!done} WHERE id = ${t.id} AND company_id = ${t.company_id}`;
  }
  return n;
}
