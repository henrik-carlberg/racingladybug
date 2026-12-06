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
import { ACCOUNTS, FORFEIT_DAYS, pickupLines, prepayLines, recognizeLines, rentalLines, vatIn } from '@/lib/laundry';

const NAMES: Record<number, string> = { [ACCOUNTS.advance]: 'Förskott tvättordrar', [ACCOUNTS.laundry]: 'Tvätt och kemtvätt, 25 % moms', [ACCOUNTS.rental]: 'Hyrtextil, 25 % moms', [ACCOUNTS.vat]: 'Utgående moms 25 %', [ACCOUNTS.receivable]: 'Kundfordringar' };
const ensure = async (tx: Tx, companyId: number, lines: { account: number }[]) => { for (const l of lines) if (NAMES[l.account]) await tx`INSERT INTO accounts (company_id, number, name) VALUES (${companyId}, ${l.account}, ${NAMES[l.account]}) ON CONFLICT DO NOTHING`; };
const bankOf = (input: Record<string, unknown>) => { const b = int(input, 'bank_account', 'Bankkonto'); if (b < 1900 || b > 1999) throw new ValidationError('Välj ett bankkonto (19xx)'); return b; };
const amt = (input: Record<string, unknown>, k: string, label: string, required = true) => { const s = str(input, k); if (!s) { if (required) throw new ValidationError(`Ange ${label}`); return 0; } const a = parseAmount(s); if (a == null || a < 0 || (required && a === 0)) throw new ValidationError(`Ogiltigt belopp: ${label}`); return a; };
const past = (input: Record<string, unknown>, k: string, label: string) => { const d = date(input, k, label); if (d > today()) throw new ValidationError('Datum framåt i tiden'); return d; };

type Order = { id: number; customer: string; ticket: string; received_on: string; gross: number; net: number; vat: number; prepaid_on: string | null; ready_on: string | null; picked_on: string | null; forfeited_on: string | null };
const ORD = sql`id, customer, ticket, to_char(received_on,'YYYY-MM-DD') AS received_on, gross::float8 AS gross, net::float8 AS net, vat::float8 AS vat, to_char(prepaid_on,'YYYY-MM-DD') AS prepaid_on,
  to_char(ready_on,'YYYY-MM-DD') AS ready_on, to_char(picked_on,'YYYY-MM-DD') AS picked_on, to_char(forfeited_on,'YYYY-MM-DD') AS forfeited_on`;
type Rental = { id: number; customer: string; items: string; monthly: number; start_on: string; ended_on: string | null };

const isPeriod = (p: string) => /^\d{4}-(0[1-9]|1[0-2])$/.test(p);
const monthEnd = (p: string) => { const [y, m] = p.split('-').map(Number); return `${p}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`; };

export async function overview(companyId: number) {
  const [orders, rentals, invoiced] = await Promise.all([
    sql<Order[]>`SELECT ${ORD} FROM laundry_orders WHERE company_id = ${companyId} ORDER BY (picked_on IS NULL AND forfeited_on IS NULL) DESC, received_on DESC, id DESC LIMIT 300`,
    sql<Rental[]>`SELECT id, customer, items, monthly::float8 AS monthly, to_char(start_on,'YYYY-MM-DD') AS start_on, to_char(ended_on,'YYYY-MM-DD') AS ended_on FROM laundry_rentals WHERE company_id = ${companyId} ORDER BY ended_on NULLS FIRST, customer`,
    sql<{ rental_id: number; period: string }[]>`SELECT rental_id, period FROM laundry_rental_invoices WHERE company_id = ${companyId}`,
  ]);
  const t = today(), forfeitBefore = addDays(t, -FORFEIT_DAYS), prev = (() => { const [y, m] = t.split('-').map(Number); return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`; })();
  return {
    orders: orders.map((o) => ({ ...o, open: !o.picked_on && !o.forfeited_on, waiting: !!o.ready_on && !o.picked_on && !o.forfeited_on, forfeitable: !!o.ready_on && !o.picked_on && !o.forfeited_on && o.ready_on < forfeitBefore })),
    rentals: rentals.map((r) => ({ ...r, prev, prevInvoiced: invoiced.some((i) => i.rental_id === r.id && i.period === prev), canInvoicePrev: !r.ended_on && r.start_on <= monthEnd(prev) })),
    deferred: orders.filter((o) => o.prepaid_on && !o.picked_on && !o.forfeited_on).reduce((s, o) => s + o.net, 0),
  };
}

export async function receive(actor: Actor, input: Record<string, unknown>) {
  const customer = str(input, 'customer', { required: true, label: 'Kund', max: 200 });
  const ticket = str(input, 'ticket', { required: true, label: 'Lappnummer', max: 40 });
  const d = past(input, 'received_on', 'Datum'); const gross = amt(input, 'gross', 'priset inklusive moms');
  const prepay = str(input, 'prepay') === 'on' || str(input, 'prepay') === '1';
  return sql.begin(async (tx) => {
    const vat = vatIn(gross);
    const ins = await tx<{ id: number }[]>`INSERT INTO laundry_orders (company_id, customer, ticket, received_on, gross, net, vat) VALUES (${actor.companyId}, ${customer}, ${ticket}, ${d}, ${gross}, ${gross - vat}, ${vat}) ON CONFLICT (company_id, ticket) DO NOTHING RETURNING id`;
    if (!ins.length) throw new ConflictError('Lappnumret finns redan');
    if (prepay) {
      const bank = bankOf(input);
      const r = prepayLines(gross, bank);
      await ensure(tx, actor.companyId, r.lines);
      const v = await createVoucher(tx, { actor, date: d, description: `Förskott tvätt lapp ${ticket}: ${customer}`, lines: fromSigned(r.lines), sourceType: 'laundry_prepay', sourceId: ins[0].id });
      await tx`UPDATE laundry_orders SET prepaid_on = ${d}, voucher_id = ${v.id} WHERE id = ${ins[0].id}`;
    }
    await auditBy(tx, actor, 'create', 'laundry_order', ins[0].id, { gross, prepay });
    return prepay ? vat : 0;
  });
}

const lock = async (tx: Tx, actor: Actor, id: number) => {
  const [o] = await tx<Order[]>`SELECT ${ORD} FROM laundry_orders WHERE id = ${id} AND company_id = ${actor.companyId} FOR UPDATE`;
  if (!o) throw new NotFoundError('Ordern');
  if (o.picked_on || o.forfeited_on) throw new ConflictError('Ordern är redan avslutad');
  return o;
};

export async function ready(actor: Actor, id: number, input: Record<string, unknown>) {
  const d = past(input, 'date', 'Datum');
  return sql.begin(async (tx) => {
    const o = await lock(tx, actor, id);
    if (o.ready_on) throw new ConflictError('Ordern är redan klar');
    if (d < o.received_on) throw new ValidationError('Datum före inlämningen');
    await tx`UPDATE laundry_orders SET ready_on = ${d} WHERE id = ${id}`;
    await auditBy(tx, actor, 'ready', 'laundry_order', id, {});
  });
}

/** Uthämtning: förskott intäktsförs, annars betalas ordern nu */
export async function pickup(actor: Actor, id: number, input: Record<string, unknown>) {
  const d = past(input, 'date', 'Datum');
  return sql.begin(async (tx) => {
    const o = await lock(tx, actor, id);
    if (!o.ready_on) throw new ValidationError('Ordern är inte klar');
    if (d < o.ready_on) throw new ValidationError('Datum före klarmarkeringen');
    const r = o.prepaid_on ? { vat: 0, lines: recognizeLines(o.net) } : pickupLines(o.gross, bankOf(input));
    await ensure(tx, actor.companyId, r.lines);
    await createVoucher(tx, { actor, date: d, description: `Uthämtad tvätt lapp ${o.ticket}: ${o.customer}`, lines: fromSigned(r.lines), sourceType: 'laundry_pickup', sourceId: id });
    await tx`UPDATE laundry_orders SET picked_on = ${d} WHERE id = ${id}`;
    await auditBy(tx, actor, 'pickup', 'laundry_order', id, { prepaid: !!o.prepaid_on });
    return o.prepaid_on ? 0 : o.gross;
  });
}

/** Ej hämtat inom 90 dagar: förskottet intäktsförs, obetald order avslutas utan bokföring */
export async function forfeit(actor: Actor, id: number, input: Record<string, unknown>) {
  const d = past(input, 'date', 'Datum');
  return sql.begin(async (tx) => {
    const o = await lock(tx, actor, id);
    if (!o.ready_on || o.ready_on >= addDays(d, -FORFEIT_DAYS)) throw new ValidationError(`Plagg får tas om hand tidigast ${FORFEIT_DAYS} dagar efter att de blivit klara`);
    if (o.prepaid_on) {
      const lines = recognizeLines(o.net);
      await ensure(tx, actor.companyId, lines);
      await createVoucher(tx, { actor, date: d, description: `Ej uthämtad tvätt lapp ${o.ticket}: förskottet intäktsförs`, lines: fromSigned(lines), sourceType: 'laundry_forfeit', sourceId: id });
    }
    await tx`UPDATE laundry_orders SET forfeited_on = ${d} WHERE id = ${id}`;
    await auditBy(tx, actor, 'forfeit', 'laundry_order', id, { prepaid: !!o.prepaid_on });
    return o.prepaid_on ? o.net : 0;
  });
}

export async function addRental(actor: Actor, input: Record<string, unknown>) {
  const customer = str(input, 'customer', { required: true, label: 'Kund', max: 200 });
  const items = str(input, 'items', { required: true, label: 'Textilier', max: 300 });
  const monthly = amt(input, 'monthly', 'månadspriset exklusive moms'); const start = date(input, 'start_on', 'Startdatum');
  const [r] = await sql<{ id: number }[]>`INSERT INTO laundry_rentals (company_id, customer, items, monthly, start_on) VALUES (${actor.companyId}, ${customer}, ${items}, ${monthly}, ${start}) RETURNING id`;
  await auditBy(sql, actor, 'create', 'laundry_rental', r.id, { monthly });
}

/** Månadsfaktura för hyrtextil (avslutad månad) */
export async function invoiceRental(actor: Actor, id: number, input: Record<string, unknown>) {
  const period = str(input, 'period');
  if (!isPeriod(period)) throw new ValidationError('Ange månad (ÅÅÅÅ-MM)');
  if (period >= today().slice(0, 7)) throw new ValidationError('Månaden är inte slut än');
  return sql.begin(async (tx) => {
    const [r] = await tx<Rental[]>`SELECT id, customer, items, monthly::float8 AS monthly, to_char(start_on,'YYYY-MM-DD') AS start_on, to_char(ended_on,'YYYY-MM-DD') AS ended_on FROM laundry_rentals WHERE id = ${id} AND company_id = ${actor.companyId}`;
    if (!r) throw new NotFoundError('Avtalet');
    if (r.start_on > monthEnd(period)) throw new ValidationError('Avtalet hade inte börjat');
    if (r.ended_on && r.ended_on < `${period}-01`) throw new ValidationError('Avtalet hade upphört');
    const l = rentalLines(r.monthly);
    const ins = await tx<{ id: number }[]>`INSERT INTO laundry_rental_invoices (company_id, rental_id, period, net, vat) VALUES (${actor.companyId}, ${id}, ${period}, ${r.monthly}, ${l.vat}) ON CONFLICT (rental_id, period) DO NOTHING RETURNING id`;
    if (!ins.length) throw new ConflictError('Månaden är redan fakturerad');
    await ensure(tx, actor.companyId, l.lines);
    const v = await createVoucher(tx, { actor, date: monthEnd(period), description: `Hyrtextil ${period}: ${r.customer}`, lines: fromSigned(l.lines), sourceType: 'laundry_rental', sourceId: ins[0].id });
    await tx`UPDATE laundry_rental_invoices SET voucher_id = ${v.id} WHERE id = ${ins[0].id}`;
    await auditBy(tx, actor, 'invoice', 'laundry_rental', id, { period });
    return r.monthly + l.vat;
  });
}

/** Att göra: klara ordrar som inte hämtats */
export async function todoCount(companyId: number) {
  const [r] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM laundry_orders WHERE company_id = ${companyId} AND ready_on IS NOT NULL AND picked_on IS NULL AND forfeited_on IS NULL`;
  return r.n;
}
