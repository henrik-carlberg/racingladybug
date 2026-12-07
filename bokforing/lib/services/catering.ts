import 'server-only';
import { sql, type Tx } from '@/lib/db';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors';
import { auditBy } from '@/lib/server/audit';
import { createVoucher } from '@/lib/server/ledger';
import { fromSigned } from '@/lib/ledger-lines';
import { parseAmount } from '@/lib/money';
import { addDays, today } from '@/lib/format';
import { date, int, str } from './input';
import type { Actor } from './actor';
import { ACCOUNTS, DEPOSIT_WARN_DAYS, FOOD_COST_WARN_PCT, costLines, depositLines, depositSplit, foodCostPct, invoiceLines, lossLines, orderTotals } from '@/lib/catering';

const NAMES: Record<number, string> = { [ACCOUNTS.food]: 'Cateringtjänster mat och servering, 12 % moms', [ACCOUNTS.drinks]: 'Drycker catering, 25 % moms', [ACCOUNTS.equipment]: 'Uthyrning utrustning catering, 25 % moms',
  [ACCOUNTS.loss]: 'Ersättning förlorad utrustning, ej momspliktig', [ACCOUNTS.advance]: 'Förskott från kunder', [ACCOUNTS.foodCost]: 'Råvaror catering', [ACCOUNTS.vat12]: 'Utgående moms 12 %',
  [ACCOUNTS.vat25]: 'Utgående moms 25 %', [ACCOUNTS.inVat]: 'Ingående moms', [ACCOUNTS.receivable]: 'Kundfordringar' };
const ensure = async (tx: Tx, companyId: number, lines: { account: number }[]) => { for (const l of lines) if (NAMES[l.account]) await tx`INSERT INTO accounts (company_id, number, name) VALUES (${companyId}, ${l.account}, ${NAMES[l.account]}) ON CONFLICT DO NOTHING`; };
const bankOf = (input: Record<string, unknown>) => { const b = int(input, 'bank_account', 'Bankkonto'); if (b < 1900 || b > 1999) throw new ValidationError('Välj ett bankkonto (19xx)'); return b; };
const amt = (input: Record<string, unknown>, k: string, label: string, required = true) => { const s = str(input, k); if (!s) { if (required) throw new ValidationError(`Ange ${label}`); return 0; } const a = parseAmount(s); if (a == null || a < 0 || (required && a === 0)) throw new ValidationError(`Ogiltigt belopp: ${label}`); return a; };
const past = (input: Record<string, unknown>, k: string, label: string) => { const d = date(input, k, label); if (d > today()) throw new ValidationError('Datum framåt i tiden'); return d; };

type Ev = { id: number; customer: string; event_date: string; guests: number; food: number; drinks: number; equipment: number; deposit_pct: number; deposit_gross: number; deposit_vat12: number; deposit_vat25: number;
  deposit_paid_on: string | null; invoiced_on: string | null; food_cost: number };
const EV = sql`id, customer, to_char(event_date,'YYYY-MM-DD') AS event_date, guests, food::float8 AS food, drinks::float8 AS drinks, equipment::float8 AS equipment, deposit_pct, deposit_gross::float8 AS deposit_gross,
  deposit_vat12::float8 AS deposit_vat12, deposit_vat25::float8 AS deposit_vat25, to_char(deposit_paid_on,'YYYY-MM-DD') AS deposit_paid_on, to_char(invoiced_on,'YYYY-MM-DD') AS invoiced_on, food_cost::float8 AS food_cost`;
const depOf = (e: Ev) => ({ gross: e.deposit_gross, vat12: e.deposit_vat12, vat25: e.deposit_vat25, net: e.deposit_gross - e.deposit_vat12 - e.deposit_vat25 });

export async function overview(companyId: number) {
  const t = today(), soon = addDays(t, DEPOSIT_WARN_DAYS);
  const [events, losses] = await Promise.all([
    sql<Ev[]>`SELECT ${EV} FROM cat_events WHERE company_id = ${companyId} AND (invoiced_on IS NULL OR event_date >= ${addDays(t, -90)}) ORDER BY (invoiced_on IS NULL) DESC, event_date, id LIMIT 100`,
    sql<{ event_id: number; description: string; amount: number }[]>`SELECT event_id, description, amount::float8 AS amount FROM cat_losses WHERE company_id = ${companyId} AND day >= ${addDays(t, -120)}`,
  ]);
  return {
    events: events.map((e) => {
      const pct = foodCostPct(e.food_cost, e.food);
      return { ...e, total: orderTotals(e).gross, deposit: depositSplit(e, e.deposit_pct).gross, pct, highCost: e.food_cost > 0 && pct > FOOD_COST_WARN_PCT,
        depositLate: e.deposit_pct > 0 && !e.deposit_paid_on && !e.invoiced_on && e.event_date <= soon, losses: losses.filter((l) => l.event_id === e.id) };
    }),
  };
}

export async function createEvent(actor: Actor, input: Record<string, unknown>) {
  const customer = str(input, 'customer', { required: true, label: 'Kund', max: 200 }); const d = date(input, 'event_date', 'Datum för evenemanget');
  const guests = int(input, 'guests', 'Antal gäster'); if (guests < 1 || guests > 100000) throw new ValidationError('Ogiltigt antal gäster');
  const food = amt(input, 'food', 'mat och servering', false), drinks = amt(input, 'drinks', 'drycker', false), equipment = amt(input, 'equipment', 'utrustning', false);
  if (!food && !drinks && !equipment) throw new ValidationError('Beställningen har inga belopp');
  const pct = int(input, 'deposit_pct', 'Handpenning'); if (pct < 0 || pct > 100) throw new ValidationError('Handpenningen ska vara 0–100 %');
  const [e] = await sql<{ id: number }[]>`INSERT INTO cat_events (company_id, customer, event_date, guests, food, drinks, equipment, deposit_pct, created_on) VALUES (${actor.companyId}, ${customer}, ${d}, ${guests}, ${food}, ${drinks}, ${equipment}, ${pct}, ${today()}) RETURNING id`;
  await auditBy(sql, actor, 'create', 'cat_event', e.id, { food, drinks, equipment, pct });
  return orderTotals({ food, drinks, equipment }).gross;
}

const lock = async (tx: Tx, actor: Actor, id: number) => {
  const [e] = await tx<Ev[]>`SELECT ${EV} FROM cat_events WHERE id = ${id} AND company_id = ${actor.companyId} FOR UPDATE`;
  if (!e) throw new NotFoundError('Beställningen');
  return e;
};

export async function depositPaid(actor: Actor, id: number, input: Record<string, unknown>) {
  const d = past(input, 'date', 'Datum'); const bank = bankOf(input);
  return sql.begin(async (tx) => {
    const e = await lock(tx, actor, id);
    if (e.invoiced_on) throw new ConflictError('Beställningen är redan slutfakturerad');
    if (e.deposit_paid_on) throw new ConflictError('Handpenningen är redan betald');
    if (!e.deposit_pct) throw new ValidationError('Beställningen har ingen handpenning');
    const dep = depositSplit(e, e.deposit_pct);
    const lines = depositLines(dep, bank);
    await ensure(tx, actor.companyId, lines);
    await createVoucher(tx, { actor, date: d, description: `Handpenning catering ${e.event_date}: ${e.customer}`, lines: fromSigned(lines), sourceType: 'cat_deposit', sourceId: id });
    await tx`UPDATE cat_events SET deposit_gross = ${dep.gross}, deposit_vat12 = ${dep.vat12}, deposit_vat25 = ${dep.vat25}, deposit_paid_on = ${d} WHERE id = ${id}`;
    await auditBy(tx, actor, 'deposit', 'cat_event', id, { gross: dep.gross });
    return dep.gross;
  });
}

export async function addCost(actor: Actor, id: number, input: Record<string, unknown>) {
  const description = str(input, 'description', { required: true, label: 'Beskrivning', max: 200 }); const gross = amt(input, 'gross', 'beloppet inklusive moms');
  const rate = int(input, 'vat_rate', 'Momssats'); if (![12, 25, 0].includes(rate)) throw new ValidationError('Ogiltig momssats');
  const d = past(input, 'day', 'Datum'); const bank = bankOf(input);
  return sql.begin(async (tx) => {
    const e = await lock(tx, actor, id);
    const r = costLines(gross, rate, bank);
    const ins = await tx<{ id: number }[]>`INSERT INTO cat_costs (company_id, event_id, day, description, gross, net, vat) VALUES (${actor.companyId}, ${id}, ${d}, ${description}, ${gross}, ${r.net}, ${r.vat}) RETURNING id`;
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `Råvaror catering ${e.event_date}: ${description}`, lines: fromSigned(r.lines), sourceType: 'cat_cost', sourceId: ins[0].id });
    await tx`UPDATE cat_costs SET voucher_id = ${v.id} WHERE id = ${ins[0].id}`;
    await tx`UPDATE cat_events SET food_cost = food_cost + ${r.net} WHERE id = ${id}`;
    await auditBy(tx, actor, 'cost', 'cat_event', id, { net: r.net });
    return foodCostPct(e.food_cost + r.net, e.food);
  });
}

export async function invoiceEvent(actor: Actor, id: number, input: Record<string, unknown>) {
  const d = past(input, 'date', 'Fakturadatum');
  return sql.begin(async (tx) => {
    const e = await lock(tx, actor, id);
    if (e.invoiced_on) throw new ConflictError('Beställningen är redan slutfakturerad');
    if (d < e.event_date) throw new ValidationError('Slutfakturan skickas tidigast samma dag som evenemanget');
    if (e.deposit_paid_on && d < e.deposit_paid_on) throw new ValidationError('Fakturadatum före handpenningen');
    const r = invoiceLines(e, depOf(e));
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `Catering ${e.event_date}: ${e.customer}, ${e.guests} gäster`, lines: fromSigned(r.lines), sourceType: 'cat_invoice', sourceId: id });
    await tx`UPDATE cat_events SET invoiced_on = ${d}, voucher_id = ${v.id} WHERE id = ${id}`;
    await auditBy(tx, actor, 'invoice', 'cat_event', id, { gross: r.gross });
    return r.due;
  });
}

export async function addLoss(actor: Actor, id: number, input: Record<string, unknown>) {
  const description = str(input, 'description', { required: true, label: 'Beskrivning', max: 200 }); const amount = amt(input, 'amount', 'ersättningen'); const d = past(input, 'day', 'Datum');
  return sql.begin(async (tx) => {
    const e = await lock(tx, actor, id);
    if (d < e.event_date) throw new ValidationError('Utrustning kan bara saknas efter evenemanget');
    const lines = lossLines(amount);
    const ins = await tx<{ id: number }[]>`INSERT INTO cat_losses (company_id, event_id, day, description, amount) VALUES (${actor.companyId}, ${id}, ${d}, ${description}, ${amount}) RETURNING id`;
    await ensure(tx, actor.companyId, lines);
    const v = await createVoucher(tx, { actor, date: d, description: `Förlorad utrustning ${e.event_date}: ${e.customer}`, lines: fromSigned(lines), sourceType: 'cat_loss', sourceId: ins[0].id });
    await tx`UPDATE cat_losses SET voucher_id = ${v.id} WHERE id = ${ins[0].id}`;
    await auditBy(tx, actor, 'loss', 'cat_event', id, { amount });
    return amount;
  });
}

/** Att göra: obetald handpenning inom en vecka före evenemanget */
export async function todoCount(companyId: number) {
  const [r] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM cat_events WHERE company_id = ${companyId} AND deposit_pct > 0 AND deposit_paid_on IS NULL AND invoiced_on IS NULL
    AND event_date <= ${addDays(today(), DEPOSIT_WARN_DAYS)}`;
  return r.n;
}
