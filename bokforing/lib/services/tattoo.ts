import 'server-only';
import { sql, type Tx } from '@/lib/db';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors';
import { auditBy } from '@/lib/server/audit';
import { createVoucher } from '@/lib/server/ledger';
import { fromSigned } from '@/lib/ledger-lines';
import { parseAmount } from '@/lib/money';
import { addDays, today } from '@/lib/format';
import { QUESTIONS, activeIn, employmentRisk, type QuestionKey } from '@/lib/chair-rental';
import { bool, date, int, str } from './input';
import type { Actor } from './actor';
import { ACCOUNTS, DEPOSIT_STALE_DAYS, chairLines, depositLines, noShowLines, saleLines, sessionLines } from '@/lib/tattoo';

const NAMES: Record<number, string> = { [ACCOUNTS.tattoo]: 'Tatueringar, 25 % moms', [ACCOUNTS.aftercare]: 'Eftervårdsprodukter, 25 % moms', [ACCOUNTS.chair]: 'Stolhyra gästartister, 25 % moms',
  [ACCOUNTS.deposit]: 'Mottagna handpenningar, tatuering', [ACCOUNTS.vat25]: 'Utgående moms 25 %', [ACCOUNTS.receivable]: 'Kundfordringar' };
const ensure = async (tx: Tx, companyId: number, lines: { account: number }[]) => { for (const l of lines) if (NAMES[l.account]) await tx`INSERT INTO accounts (company_id, number, name) VALUES (${companyId}, ${l.account}, ${NAMES[l.account]}) ON CONFLICT DO NOTHING`; };
const bankOf = (input: Record<string, unknown>) => { const b = int(input, 'bank_account', 'Bankkonto'); if (b < 1900 || b > 1999) throw new ValidationError('Välj ett bankkonto (19xx)'); return b; };
const amt = (input: Record<string, unknown>, k: string, label: string, required = true) => { const s = str(input, k); if (!s) { if (required) throw new ValidationError(`Ange ${label}`); return 0; } const a = parseAmount(s); if (a == null || a < 0 || (required && a === 0)) throw new ValidationError(`Ogiltigt belopp: ${label}`); return a; };
const past = (input: Record<string, unknown>, k: string, label: string) => { const d = date(input, k, label); if (d > today()) throw new ValidationError('Datum framåt i tiden'); return d; };
const answers = (input: Record<string, unknown>) => Object.fromEntries(QUESTIONS.map((q) => [q.key, bool(input, q.key)])) as Record<QuestionKey, boolean>;

type Booking = { id: number; customer: string; artist: string; session_on: string; deposit: number; deposit_paid_on: string | null; status: 'booked' | 'done' | 'noshow'; price: number | null; closed_on: string | null };
const BK = sql`id, customer, artist, to_char(session_on,'YYYY-MM-DD') AS session_on, deposit::float8 AS deposit, to_char(deposit_paid_on,'YYYY-MM-DD') AS deposit_paid_on, status, price::float8 AS price, to_char(closed_on,'YYYY-MM-DD') AS closed_on`;

export async function overview(companyId: number) {
  const t = today(), stale = addDays(t, -DEPOSIT_STALE_DAYS), period = t.slice(0, 7);
  const [bookings, sales, guests, charges] = await Promise.all([
    sql<Booking[]>`SELECT ${BK} FROM tt_bookings WHERE company_id = ${companyId} AND (status = 'booked' OR closed_on >= ${addDays(t, -60)}) ORDER BY (status = 'booked') DESC, session_on, id LIMIT 200`,
    sql<{ id: number; day: string; description: string; gross: number; vat: number }[]>`SELECT id, to_char(day,'YYYY-MM-DD') AS day, description, gross::float8 AS gross, vat::float8 AS vat FROM tt_sales WHERE company_id = ${companyId} ORDER BY day DESC, id DESC LIMIT 30`,
    sql<{ id: number; name: string; orgnr: string; monthly_rent: number; start_on: string; end_on: string | null; fixed_hours: boolean; salon_prices: boolean; salon_checkout: boolean; salon_bookings: boolean; salon_tools: boolean }[]>`
      SELECT id, name, orgnr, monthly_rent::float8 AS monthly_rent, to_char(start_on,'YYYY-MM-DD') AS start_on, to_char(end_on,'YYYY-MM-DD') AS end_on, fixed_hours, salon_prices, salon_checkout, salon_bookings, salon_tools
      FROM tt_guests WHERE company_id = ${companyId} ORDER BY name`,
    sql<{ guest_id: number; period: string; net: number }[]>`SELECT guest_id, period, net::float8 AS net FROM tt_guest_charges WHERE company_id = ${companyId} AND period >= ${`${Number(period.slice(0, 4)) - 1}${period.slice(4)}`} ORDER BY period DESC`,
  ]);
  return {
    bookings: bookings.map((b) => ({ ...b, stale: b.status === 'booked' && !!b.deposit_paid_on && b.deposit > 0 && b.deposit_paid_on < stale })),
    sales, period,
    guests: guests.map((g) => ({ ...g, risk: employmentRisk(g), active: activeIn({ startOn: g.start_on, endOn: g.end_on }, period), charged: charges.filter((c) => c.guest_id === g.id).map((c) => c.period) })),
    held: bookings.filter((b) => b.status === 'booked').reduce((s, b) => s + b.deposit, 0),
  };
}

/** Bokning: handpenningen momsas när den betalas */
export async function book(actor: Actor, input: Record<string, unknown>) {
  const customer = str(input, 'customer', { required: true, label: 'Kund', max: 200 }); const artist = str(input, 'artist', { max: 100 });
  const sessionOn = date(input, 'session_on', 'Sessionsdag'); const deposit = amt(input, 'deposit', 'handpenningen inklusive moms', false);
  return sql.begin(async (tx) => {
    let paidOn: string | null = null, bank = 0;
    if (deposit > 0) { paidOn = past(input, 'paid_on', 'Betaldatum'); bank = bankOf(input); }
    const [r] = await tx<{ id: number }[]>`INSERT INTO tt_bookings (company_id, customer, artist, session_on, deposit, deposit_paid_on) VALUES (${actor.companyId}, ${customer}, ${artist}, ${sessionOn}, ${deposit}, ${paidOn}) RETURNING id`;
    if (deposit > 0 && paidOn) {
      const l = depositLines(deposit, bank);
      await ensure(tx, actor.companyId, l.lines);
      await createVoucher(tx, { actor, date: paidOn, description: `Handpenning tatuering: ${customer}`, lines: fromSigned(l.lines), sourceType: 'tt_deposit', sourceId: r.id });
    }
    await auditBy(tx, actor, 'create', 'tt_booking', r.id, { deposit });
    return { id: r.id, deposit };
  });
}

export async function complete(actor: Actor, id: number, input: Record<string, unknown>) {
  const gross = amt(input, 'price', 'sessionens pris inklusive moms'); const d = past(input, 'date', 'Datum'); const bank = bankOf(input);
  return sql.begin(async (tx) => {
    const [b] = await tx<Booking[]>`SELECT ${BK} FROM tt_bookings WHERE id = ${id} AND company_id = ${actor.companyId} FOR UPDATE`;
    if (!b) throw new NotFoundError('Bokningen');
    if (b.status !== 'booked') throw new ConflictError('Bokningen är redan avslutad');
    if (gross < b.deposit) throw new ValidationError('Priset är lägre än handpenningen');
    if (b.deposit_paid_on && d < b.deposit_paid_on) throw new ValidationError('Datum före handpenningen');
    const l = sessionLines({ gross, deposit: b.deposit, bank });
    await ensure(tx, actor.companyId, l.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `Tatuering: ${b.customer}${b.artist ? ` (${b.artist})` : ''}`, lines: fromSigned(l.lines), sourceType: 'tt_session', sourceId: id });
    await tx`UPDATE tt_bookings SET status = 'done', price = ${gross}, closed_on = ${d}, voucher_id = ${v.id} WHERE id = ${id}`;
    await auditBy(tx, actor, 'complete', 'tt_booking', id, { gross });
    return l.due;
  });
}

/** Utebliven kund: handpenningen behålls och blir intäkt – momsen redovisades redan när den betalades */
export async function noShow(actor: Actor, id: number, input: Record<string, unknown>) {
  const d = past(input, 'date', 'Datum');
  return sql.begin(async (tx) => {
    const [b] = await tx<Booking[]>`SELECT ${BK} FROM tt_bookings WHERE id = ${id} AND company_id = ${actor.companyId} FOR UPDATE`;
    if (!b) throw new NotFoundError('Bokningen');
    if (b.status !== 'booked') throw new ConflictError('Bokningen är redan avslutad');
    if (d < b.session_on) throw new ValidationError('Sessionen har inte varit än');
    let voucherId: number | null = null;
    const l = noShowLines(b.deposit);
    if (b.deposit > 0) {
      await ensure(tx, actor.companyId, l.lines);
      voucherId = (await createVoucher(tx, { actor, date: d, description: `Utebliven kund, behållen handpenning: ${b.customer}`, lines: fromSigned(l.lines), sourceType: 'tt_noshow', sourceId: id })).id;
    }
    await tx`UPDATE tt_bookings SET status = 'noshow', closed_on = ${d}, voucher_id = ${voucherId} WHERE id = ${id}`;
    await auditBy(tx, actor, 'noshow', 'tt_booking', id, { net: l.net });
    return b.deposit;
  });
}

export async function sell(actor: Actor, input: Record<string, unknown>) {
  const description = str(input, 'description', { required: true, label: 'Produkt', max: 200 }); const gross = amt(input, 'gross', 'beloppet inklusive moms');
  const d = past(input, 'day', 'Datum'); const bank = bankOf(input);
  return sql.begin(async (tx) => {
    const l = saleLines(gross, bank);
    const [r] = await tx<{ id: number }[]>`INSERT INTO tt_sales (company_id, day, description, gross, vat) VALUES (${actor.companyId}, ${d}, ${description}, ${gross}, ${l.vat}) RETURNING id`;
    await ensure(tx, actor.companyId, l.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `Eftervård: ${description}`, lines: fromSigned(l.lines), sourceType: 'tt_sale', sourceId: r.id });
    await tx`UPDATE tt_sales SET voucher_id = ${v.id} WHERE id = ${r.id}`;
    await auditBy(tx, actor, 'create', 'tt_sale', r.id, { gross });
    return l.vat;
  });
}

export async function addGuest(actor: Actor, input: Record<string, unknown>) {
  const name = str(input, 'name', { required: true, label: 'Gästartist', max: 200 });
  const orgnr = str(input, 'orgnr', { required: true, label: 'Organisations- eller personnummer', max: 20 }).replace(/\D/g, '');
  if (!/^\d{10}$/.test(orgnr)) throw new ValidationError('Organisations- eller personnumret ska ha tio siffror');
  const rent = amt(input, 'monthly_rent', 'stolhyran exklusive moms'); const start = date(input, 'start_on', 'Från');
  const a = answers(input);
  const [r] = await sql<{ id: number }[]>`INSERT INTO tt_guests (company_id, name, orgnr, monthly_rent, start_on, fixed_hours, salon_prices, salon_checkout, salon_bookings, salon_tools)
    VALUES (${actor.companyId}, ${name}, ${orgnr}, ${rent}, ${start}, ${a.fixed_hours}, ${a.salon_prices}, ${a.salon_checkout}, ${a.salon_bookings}, ${a.salon_tools}) RETURNING id`;
  await auditBy(sql, actor, 'create', 'tt_guest', r.id, { rent });
  return employmentRisk(a);
}

/** Debitera månadens stolhyra för alla aktiva gästartister */
export async function chargeGuests(actor: Actor, input: Record<string, unknown>) {
  const period = str(input, 'period', { required: true, label: 'Månad' });
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) throw new ValidationError('Månad måste anges som ÅÅÅÅ-MM');
  const d = past(input, 'date', 'Fakturadatum');
  if (period > d.slice(0, 7)) throw new ValidationError('Månaden har inte börjat');
  return sql.begin(async (tx) => {
    await tx`SELECT pg_advisory_xact_lock(hashtext(${'tt_chair:' + actor.companyId + ':' + period}))`;
    const guests = await tx<{ id: number; name: string; monthly_rent: number; start_on: string; end_on: string | null }[]>`SELECT g.id, g.name, g.monthly_rent::float8 AS monthly_rent, to_char(g.start_on,'YYYY-MM-DD') AS start_on,
      to_char(g.end_on,'YYYY-MM-DD') AS end_on FROM tt_guests g WHERE g.company_id = ${actor.companyId} AND NOT EXISTS (SELECT 1 FROM tt_guest_charges c WHERE c.guest_id = g.id AND c.period = ${period})`;
    const due = guests.filter((g) => activeIn({ startOn: g.start_on, endOn: g.end_on }, period));
    if (!due.length) throw new ConflictError('Alla aktiva gästartister är redan debiterade för månaden');
    let total = 0;
    for (const g of due) {
      const l = chairLines(g.monthly_rent);
      const [row] = await tx<{ id: number }[]>`INSERT INTO tt_guest_charges (company_id, guest_id, period, net, vat) VALUES (${actor.companyId}, ${g.id}, ${period}, ${g.monthly_rent}, ${l.vat}) RETURNING id`;
      await ensure(tx, actor.companyId, l.lines);
      const v = await createVoucher(tx, { actor, date: d, description: `Stolhyra gästartist ${period}: ${g.name}`, lines: fromSigned(l.lines), sourceType: 'tt_chair', sourceId: row.id });
      await tx`UPDATE tt_guest_charges SET voucher_id = ${v.id} WHERE id = ${row.id}`;
      total += g.monthly_rent + l.vat;
    }
    await auditBy(tx, actor, 'charge', 'tt_chair', null, { period, count: due.length });
    return { count: due.length, total };
  });
}

/** Att göra: handpenningar äldre än 90 dagar utan genomförd session */
export async function todoCount(companyId: number) {
  const [r] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM tt_bookings WHERE company_id = ${companyId} AND status = 'booked' AND deposit > 0 AND deposit_paid_on < ${addDays(today(), -DEPOSIT_STALE_DAYS)}`;
  return r.n;
}
