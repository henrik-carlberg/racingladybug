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
import { ACCOUNTS, RETURN_DAYS, prevQuarter, quarterEnd, releaseLines, reserveLeft, returnLines, storeDayLines, tradeLines } from '@/lib/bookstore';

const NAMES: Record<number, string> = { [ACCOUNTS.books]: 'Bokförsäljning butik, 6 % moms', [ACCOUNTS.other]: 'Övrig butiksförsäljning, 25 % moms', [ACCOUNTS.trade]: 'Förlagsförsäljning till bokhandel, 6 % moms',
  [ACCOUNTS.returns]: 'Returer', [ACCOUNTS.reserveCost]: 'Förändring av returreserv', [ACCOUNTS.reserve]: 'Reserv för returer', [ACCOUNTS.vat6]: 'Utgående moms 6 %', [ACCOUNTS.vat25]: 'Utgående moms 25 %', [ACCOUNTS.receivable]: 'Kundfordringar' };
const ensure = async (tx: Tx, companyId: number, lines: { account: number }[]) => { for (const l of lines) if (NAMES[l.account]) await tx`INSERT INTO accounts (company_id, number, name) VALUES (${companyId}, ${l.account}, ${NAMES[l.account]}) ON CONFLICT DO NOTHING`; };
const bankOf = (input: Record<string, unknown>) => { const b = int(input, 'bank_account', 'Bankkonto'); if (b < 1900 || b > 1999) throw new ValidationError('Välj ett bankkonto (19xx)'); return b; };
const amt = (input: Record<string, unknown>, k: string, label: string, required = true) => { const s = str(input, k); if (!s) { if (required) throw new ValidationError(`Ange ${label}`); return 0; } const a = parseAmount(s); if (a == null || a < 0 || (required && a === 0)) throw new ValidationError(`Ogiltigt belopp: ${label}`); return a; };
const past = (input: Record<string, unknown>, k: string, label: string) => { const d = date(input, k, label); if (d > today()) throw new ValidationError('Datum framåt i tiden'); return d; };

type Invoice = { id: number; store: string; invoiced_on: string; net: number; vat: number; return_pct: number; reserve: number; returned: number; released: number; closed_on: string | null };
const INV = sql`id, store, to_char(invoiced_on,'YYYY-MM-DD') AS invoiced_on, net::float8 AS net, vat::float8 AS vat, return_pct, reserve::float8 AS reserve, returned::float8 AS returned, released::float8 AS released, to_char(closed_on,'YYYY-MM-DD') AS closed_on`;

export async function overview(companyId: number) {
  const [days, invoices, reviews] = await Promise.all([
    sql<{ day: string; books: number; other: number }[]>`SELECT to_char(day,'YYYY-MM-DD') AS day, books::float8 AS books, other::float8 AS other FROM book_store_days WHERE company_id = ${companyId} ORDER BY day DESC LIMIT 31`,
    sql<Invoice[]>`SELECT ${INV} FROM book_trade_invoices WHERE company_id = ${companyId} ORDER BY closed_on NULLS FIRST, invoiced_on DESC, id DESC LIMIT 300`,
    sql<{ quarter: string; released: number }[]>`SELECT quarter, released::float8 AS released FROM book_reserve_reviews WHERE company_id = ${companyId} ORDER BY quarter DESC LIMIT 8`,
  ]);
  const t = today();
  const rows = invoices.map((i) => ({ ...i, left: reserveLeft(i), expired: !i.closed_on && addDays(i.invoiced_on, RETURN_DAYS) < t }));
  return { days, invoices: rows, reviews, reserve: rows.filter((i) => !i.closed_on).reduce((s, i) => s + i.left, 0), due: prevQuarter(t), dueDone: reviews.some((r) => r.quarter === prevQuarter(t)) };
}

export async function bookDay(actor: Actor, input: Record<string, unknown>) {
  const d = past(input, 'day', 'Datum'); const books = amt(input, 'books', 'böcker', false), other = amt(input, 'other', 'övrigt', false); const bank = bankOf(input);
  if (books + other <= 0) throw new ValidationError('Ange dagens försäljning');
  return sql.begin(async (tx) => {
    const ins = await tx<{ id: number }[]>`INSERT INTO book_store_days (company_id, day, books, other) VALUES (${actor.companyId}, ${d}, ${books}, ${other}) ON CONFLICT (company_id, day) DO NOTHING RETURNING id`;
    if (!ins.length) throw new ConflictError('Dagen är redan bokförd');
    const r = storeDayLines({ books, other, bank });
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `Dagskassa bokhandel ${d}`, lines: fromSigned(r.lines), sourceType: 'book_store_day', sourceId: ins[0].id });
    await tx`UPDATE book_store_days SET voucher_id = ${v.id} WHERE id = ${ins[0].id}`;
    await auditBy(tx, actor, 'create', 'book_store_day', ins[0].id, { books, other });
    return r.vat;
  });
}

/** Förlagsfaktura till bokhandel med reserv för returer */
export async function invoice(actor: Actor, input: Record<string, unknown>) {
  const store = str(input, 'store', { required: true, label: 'Bokhandel', max: 200 });
  const d = past(input, 'invoiced_on', 'Fakturadatum'); const net = amt(input, 'net', 'beloppet exklusive moms');
  const pct = optInt(input, 'return_pct', 'Returandel') ?? 0;
  if (pct < 0 || pct > 100) throw new ValidationError('Returandel 0–100 %');
  return sql.begin(async (tx) => {
    const r = tradeLines({ net, returnPct: pct });
    const [i] = await tx<{ id: number }[]>`INSERT INTO book_trade_invoices (company_id, store, invoiced_on, net, vat, return_pct, reserve) VALUES (${actor.companyId}, ${store}, ${d}, ${net}, ${r.vat}, ${pct}, ${r.reserve}) RETURNING id`;
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `Förlagsfaktura ${store} (returreserv ${pct} %)`, lines: fromSigned(r.lines), sourceType: 'book_trade_invoice', sourceId: i.id });
    await tx`UPDATE book_trade_invoices SET voucher_id = ${v.id} WHERE id = ${i.id}`;
    await auditBy(tx, actor, 'create', 'book_trade_invoice', i.id, { net, reserve: r.reserve });
    return r;
  });
}

/** Retur från bokhandel inom returfristen */
export async function registerReturn(actor: Actor, id: number, input: Record<string, unknown>) {
  const d = past(input, 'date', 'Datum'); const net = amt(input, 'net', 'returens belopp exklusive moms');
  return sql.begin(async (tx) => {
    const [i] = await tx<Invoice[]>`SELECT ${INV} FROM book_trade_invoices WHERE id = ${id} AND company_id = ${actor.companyId} FOR UPDATE`;
    if (!i) throw new NotFoundError('Fakturan');
    if (i.closed_on) throw new ConflictError('Returfristen är stängd för fakturan');
    if (d < i.invoiced_on) throw new ValidationError('Datum före fakturan');
    if (d > addDays(i.invoiced_on, RETURN_DAYS)) throw new ValidationError(`Returfristen (${RETURN_DAYS} dagar) har gått ut`);
    if (i.returned + net > i.net) throw new ValidationError('Returerna överstiger fakturan');
    const r = returnLines({ net, reserveLeft: reserveLeft(i) });
    await ensure(tx, actor.companyId, r.lines);
    await createVoucher(tx, { actor, date: d, description: `Retur från ${i.store}`, lines: fromSigned(r.lines), sourceType: 'book_return', sourceId: id });
    await tx`UPDATE book_trade_invoices SET returned = returned + ${net} WHERE id = ${id}`;
    await auditBy(tx, actor, 'return', 'book_trade_invoice', id, { net, excess: r.excess });
    return r;
  });
}

/** Kvartalsavstämning: reserv för fakturor vars returfrist gått ut löses upp */
export async function review(actor: Actor, input: Record<string, unknown>) {
  const quarter = str(input, 'quarter');
  if (!/^\d{4}-Q[1-4]$/.test(quarter)) throw new ValidationError('Ange kvartal (ÅÅÅÅ-Qn)');
  const end = quarterEnd(quarter);
  if (end >= today()) throw new ValidationError('Kvartalet är inte slut än');
  return sql.begin(async (tx) => {
    await tx`SELECT pg_advisory_xact_lock(hashtext(${`book_review:${actor.companyId}`}))`;
    const ins = await tx<{ id: number }[]>`INSERT INTO book_reserve_reviews (company_id, quarter, released) VALUES (${actor.companyId}, ${quarter}, 0) ON CONFLICT (company_id, quarter) DO NOTHING RETURNING id`;
    if (!ins.length) throw new ConflictError('Kvartalet är redan avstämt');
    const open = await tx<Invoice[]>`SELECT ${INV} FROM book_trade_invoices WHERE company_id = ${actor.companyId} AND closed_on IS NULL AND invoiced_on + ${RETURN_DAYS}::int < ${end}::date FOR UPDATE`;
    let total = 0;
    for (const i of open) { const left = reserveLeft(i); total += left; await tx`UPDATE book_trade_invoices SET released = released + ${left}, closed_on = ${end} WHERE id = ${i.id}`; }
    if (total > 0) {
      const lines = releaseLines(total);
      await ensure(tx, actor.companyId, lines);
      const v = await createVoucher(tx, { actor, date: end, description: `Upplöst returreserv ${quarter} (${open.length} fakturor)`, lines: fromSigned(lines), sourceType: 'book_reserve_review', sourceId: ins[0].id });
      await tx`UPDATE book_reserve_reviews SET released = ${total}, voucher_id = ${v.id} WHERE id = ${ins[0].id}`;
    }
    await auditBy(tx, actor, 'review', 'book_reserve', ins[0].id, { quarter, released: total, closed: open.length });
    return { released: total, closed: open.length };
  });
}

/** Att göra: förra kvartalets avstämning saknas när det finns förlagsfakturor */
export async function todoCount(companyId: number) {
  const q = prevQuarter(today());
  const [r] = await sql<{ n: number }[]>`SELECT (EXISTS (SELECT 1 FROM book_trade_invoices WHERE company_id = ${companyId} AND invoiced_on <= ${quarterEnd(q)}) AND NOT EXISTS (SELECT 1 FROM book_reserve_reviews WHERE company_id = ${companyId} AND quarter = ${q}))::int AS n`;
  return r.n;
}
