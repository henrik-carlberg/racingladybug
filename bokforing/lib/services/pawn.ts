import 'server-only';
import { sql, type Tx } from '@/lib/db';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors';
import { auditBy } from '@/lib/server/audit';
import { createVoucher } from '@/lib/server/ledger';
import { fromSigned } from '@/lib/ledger-lines';
import { parseAmount } from '@/lib/money';
import { addDays, today } from '@/lib/format';
import { date, int, optInt, str } from './input';
import type { Actor } from './actor';
import { ACCOUNTS, DUE_SOON_DAYS, addMonths, auctionLines, extendLines, forfeitDate, interest, lendLines, redeemLines, surplusLines } from '@/lib/pawn';

const NAMES: Record<number, string> = { [ACCOUNTS.loans]: 'Lånefordringar mot pant', [ACCOUNTS.interest]: 'Ränteintäkter pantlån', [ACCOUNTS.loss]: 'Konstaterade förluster pantlån', [ACCOUNTS.surplus]: 'Skuld till pantsättare (auktionsöverskott)', [ACCOUNTS.forfeited]: 'Preskriberade auktionsöverskott' };
const ensure = async (tx: Tx, companyId: number, lines: { account: number }[]) => { for (const l of lines) if (NAMES[l.account]) await tx`INSERT INTO accounts (company_id, number, name) VALUES (${companyId}, ${l.account}, ${NAMES[l.account]}) ON CONFLICT DO NOTHING`; };
const bankOf = (input: Record<string, unknown>) => { const b = int(input, 'bank_account', 'Bankkonto'); if (b < 1900 || b > 1999) throw new ValidationError('Välj ett bankkonto (19xx)'); return b; };
const termOf = (input: Record<string, unknown>) => { const m = optInt(input, 'months', 'Löptid') ?? 3; if (m < 1 || m > 12) throw new ValidationError('Löptiden är 1–12 månader'); return m; };

type Loan = { id: number; number: string; item: string; valuation: number; principal: number; monthly_rate: number; lent_on: string; interest_from: string; due_on: string; status: 'open' | 'redeemed' | 'auctioned'; closed_on: string | null;
  sale_price: number | null; surplus: number | null; loss: number | null; surplus_settled_on: string | null; surplus_settlement: 'paid' | 'forfeited' | null };
const COLS = sql`id, number, item, valuation::float8 AS valuation, principal::float8 AS principal, monthly_rate::float8 AS monthly_rate, to_char(lent_on,'YYYY-MM-DD') AS lent_on, to_char(interest_from,'YYYY-MM-DD') AS interest_from,
  to_char(due_on,'YYYY-MM-DD') AS due_on, status, to_char(closed_on,'YYYY-MM-DD') AS closed_on, sale_price::float8 AS sale_price, surplus::float8 AS surplus, loss::float8 AS loss, to_char(surplus_settled_on,'YYYY-MM-DD') AS surplus_settled_on, surplus_settlement`;

export async function overview(companyId: number) {
  const loans = await sql<Loan[]>`SELECT ${COLS} FROM pawn_loans WHERE company_id = ${companyId} ORDER BY (status = 'open') DESC, due_on, id DESC LIMIT 500`;
  const t = today(), soon = addDays(t, DUE_SOON_DAYS);
  const rows = loans.map((l) => ({ ...l, accrued: l.status === 'open' ? interest({ principal: l.principal, ratePct: l.monthly_rate, from: l.interest_from, to: t < l.interest_from ? l.interest_from : t, first: l.interest_from === l.lent_on }) : 0,
    overdue: l.status === 'open' && l.due_on < t, dueSoon: l.status === 'open' && l.due_on >= t && l.due_on <= soon,
    forfeitOn: l.status === 'auctioned' && l.surplus ? forfeitDate(l.closed_on!) : null }));
  const open = rows.filter((r) => r.status === 'open');
  return { loans: rows, outstanding: open.reduce((s, r) => s + r.principal, 0), accrued: open.reduce((s, r) => s + r.accrued, 0),
    surplusDebt: rows.filter((r) => r.surplus && !r.surplus_settled_on).reduce((s, r) => s + (r.surplus ?? 0), 0) };
}

export async function lend(actor: Actor, input: Record<string, unknown>) {
  const number = str(input, 'number', { required: true, label: 'Lånenummer', max: 40 });
  const item = str(input, 'item', { required: true, label: 'Pant', max: 200 });
  const valuation = parseAmount(str(input, 'valuation')), principal = parseAmount(str(input, 'principal'));
  if (valuation == null || valuation <= 0) throw new ValidationError('Ange värderingen');
  if (principal == null || principal <= 0) throw new ValidationError('Ange lånebeloppet');
  if (principal > valuation) throw new ValidationError('Lånet får inte överstiga värderingen');
  const rate = Number(str(input, 'monthly_rate').replace(',', '.'));
  if (!str(input, 'monthly_rate') || !Number.isFinite(rate) || rate < 0 || rate > 10) throw new ValidationError('Ange månadsränta i procent (0–10)');
  const lent = date(input, 'lent_on', 'Datum');
  const due = addMonths(lent, termOf(input));
  const bank = bankOf(input);
  return sql.begin(async (tx) => {
    const r = await tx<{ id: number }[]>`INSERT INTO pawn_loans (company_id, number, item, valuation, principal, monthly_rate, lent_on, interest_from, due_on)
      VALUES (${actor.companyId}, ${number}, ${item}, ${valuation}, ${principal}, ${Math.round(rate * 100) / 100}, ${lent}, ${lent}, ${due}) ON CONFLICT (company_id, number) DO NOTHING RETURNING id`;
    if (!r.length) throw new ConflictError('Lånenumret finns redan');
    const l = lendLines(principal, bank);
    await ensure(tx, actor.companyId, l);
    const v = await createVoucher(tx, { actor, date: lent, description: `Pantlån ${number}: ${item}`, lines: fromSigned(l), sourceType: 'pawn_loan', sourceId: r[0].id });
    await tx`UPDATE pawn_loans SET voucher_id = ${v.id} WHERE id = ${r[0].id}`;
    await auditBy(tx, actor, 'create', 'pawn_loan', r[0].id, { principal, rate });
    return due;
  });
}

const lockOpen = async (tx: Tx, actor: Actor, id: number) => {
  const [l] = await tx<Loan[]>`SELECT ${COLS} FROM pawn_loans WHERE id = ${id} AND company_id = ${actor.companyId} FOR UPDATE`;
  if (!l) throw new NotFoundError('Lånet');
  if (l.status !== 'open') throw new ConflictError('Lånet är redan avslutat');
  return l;
};
const accruedTo = (l: Loan, d: string) => { if (d < l.interest_from) throw new ValidationError('Datum före senaste räntebetalning'); return interest({ principal: l.principal, ratePct: l.monthly_rate, from: l.interest_from, to: d, first: l.interest_from === l.lent_on }); };

/** Förlängning: räntan betalas och lånet löper vidare */
export async function extend(actor: Actor, loanId: number, input: Record<string, unknown>) {
  const d = date(input, 'date', 'Datum'); const months = termOf(input); const bank = bankOf(input);
  return sql.begin(async (tx) => {
    const l = await lockOpen(tx, actor, loanId);
    const i = accruedTo(l, d);
    const due = addMonths(d, months);
    if (i) {
      const lines = extendLines(i, bank);
      await ensure(tx, actor.companyId, lines);
      await createVoucher(tx, { actor, date: d, description: `Ränta vid förlängning, pantlån ${l.number}`, lines: fromSigned(lines), sourceType: 'pawn_interest', sourceId: loanId });
    }
    await tx`UPDATE pawn_loans SET interest_from = ${d}, due_on = ${due} WHERE id = ${loanId}`;
    await auditBy(tx, actor, 'extend', 'pawn_loan', loanId, { interest: i, due });
    return { interest: i, due };
  });
}

export async function redeem(actor: Actor, loanId: number, input: Record<string, unknown>) {
  const d = date(input, 'date', 'Datum'); const bank = bankOf(input);
  return sql.begin(async (tx) => {
    const l = await lockOpen(tx, actor, loanId);
    const i = accruedTo(l, d);
    const lines = redeemLines({ principal: l.principal, interest: i, bank });
    await ensure(tx, actor.companyId, lines);
    const v = await createVoucher(tx, { actor, date: d, description: `Inlösen pantlån ${l.number}`, lines: fromSigned(lines), sourceType: 'pawn_redeem', sourceId: loanId });
    await tx`UPDATE pawn_loans SET status = 'redeemed', closed_on = ${d}, close_voucher_id = ${v.id} WHERE id = ${loanId}`;
    await auditBy(tx, actor, 'redeem', 'pawn_loan', loanId, { interest: i });
    return { interest: i, total: l.principal + i };
  });
}

/** Auktion efter förfallodagen. proceeds = nettointäkt efter auktionskostnader */
export async function auction(actor: Actor, loanId: number, input: Record<string, unknown>) {
  const d = date(input, 'date', 'Auktionsdatum'); const bank = bankOf(input);
  const proceeds = parseAmount(str(input, 'proceeds'));
  if (proceeds == null || proceeds < 0) throw new ValidationError('Ange nettointäkten från auktionen');
  return sql.begin(async (tx) => {
    const l = await lockOpen(tx, actor, loanId);
    if (d <= l.due_on) throw new ValidationError('Panten får säljas först efter förfallodagen');
    const i = accruedTo(l, d);
    const r = auctionLines({ principal: l.principal, interest: i, proceeds, bank });
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `Auktion pant ${l.number}: ${l.item}`, lines: fromSigned(r.lines), sourceType: 'pawn_auction', sourceId: loanId });
    await tx`UPDATE pawn_loans SET status = 'auctioned', closed_on = ${d}, sale_price = ${proceeds}, surplus = ${r.surplus}, loss = ${r.loss}, close_voucher_id = ${v.id} WHERE id = ${loanId}`;
    await auditBy(tx, actor, 'auction', 'pawn_loan', loanId, { proceeds, surplus: r.surplus, loss: r.loss });
    return { surplus: r.surplus, loss: r.loss, interest: r.interestCovered };
  });
}

/** Överskott betalas ut till pantsättaren, eller tillfaller pantbanken efter tre år */
export async function settleSurplus(actor: Actor, loanId: number, input: Record<string, unknown>) {
  const how = str(input, 'how') as 'paid' | 'forfeited';
  if (!['paid', 'forfeited'].includes(how)) throw new ValidationError('Välj utbetalning eller preskription');
  const d = date(input, 'date', 'Datum'); const bank = how === 'paid' ? bankOf(input) : 0;
  return sql.begin(async (tx) => {
    const [l] = await tx<Loan[]>`SELECT ${COLS} FROM pawn_loans WHERE id = ${loanId} AND company_id = ${actor.companyId} FOR UPDATE`;
    if (!l) throw new NotFoundError('Lånet');
    if (l.status !== 'auctioned' || !l.surplus) throw new ValidationError('Inget överskott att reglera');
    if (l.surplus_settled_on) throw new ConflictError('Överskottet är redan reglerat');
    if (d < l.closed_on!) throw new ValidationError('Datum före auktionen');
    if (how === 'forfeited' && d < forfeitDate(l.closed_on!)) throw new ValidationError(`Överskottet tillfaller pantbanken först ${forfeitDate(l.closed_on!)}`);
    const lines = surplusLines(l.surplus, how, bank);
    await ensure(tx, actor.companyId, lines);
    await createVoucher(tx, { actor, date: d, description: how === 'paid' ? `Auktionsöverskott utbetalt, pantlån ${l.number}` : `Preskriberat auktionsöverskott, pantlån ${l.number}`, lines: fromSigned(lines), sourceType: 'pawn_surplus', sourceId: loanId });
    await tx`UPDATE pawn_loans SET surplus_settled_on = ${d}, surplus_settlement = ${how} WHERE id = ${loanId}`;
    await auditBy(tx, actor, 'surplus', 'pawn_loan', loanId, { how, surplus: l.surplus });
    return l.surplus;
  });
}

/** Att göra: förfallna lån som inte lösts in eller auktionerats, och överskott som preskriberats */
export async function todoCount(companyId: number) {
  const t = today();
  const [r] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM pawn_loans WHERE company_id = ${companyId} AND (
    (status = 'open' AND due_on < ${t}) OR (status = 'auctioned' AND surplus > 0 AND surplus_settled_on IS NULL AND closed_on + interval '3 years' <= ${t}::date))`;
  return r.n;
}
