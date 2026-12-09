import 'server-only';
import { sql, type Tx } from '@/lib/db';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors';
import { auditBy } from '@/lib/server/audit';
import { createVoucher } from '@/lib/server/ledger';
import { fromSigned } from '@/lib/ledger-lines';
import { parseAmount } from '@/lib/money';
import { addDays, today } from '@/lib/format';
import type { Actor } from './actor';
import { randomInt } from 'node:crypto';
import { date, int, str } from './input';
import { ACCOUNTS, bookingLines, cancelLines, expireLines, packageLines, parseSlot, playLines, returnToVoucherLines, utilisation, voucherExpires, voucherLines, voucherPart } from '@/lib/experience';

const NAMES: Record<number, string> = { [ACCOUNTS.activity]: 'Upplevelser och escape room, 25 % moms', [ACCOUNTS.food]: 'Mat i företagspaket, 12 % moms', [ACCOUNTS.deferred]: 'Förbetalda bokningar',
  [ACCOUNTS.voucher]: 'Presentkort (skuld)', [ACCOUNTS.receivable]: 'Kundfordringar', [ACCOUNTS.vat25]: 'Utgående moms 25 %', [ACCOUNTS.vat12]: 'Utgående moms 12 %' };
const ensure = async (tx: Tx, companyId: number, lines: { account: number }[]) => { for (const l of lines) if (NAMES[l.account]) await tx`INSERT INTO accounts (company_id, number, name) VALUES (${companyId}, ${l.account}, ${NAMES[l.account]}) ON CONFLICT DO NOTHING`; };
const bankOf = (input: Record<string, unknown>) => { const b = int(input, 'bank_account', 'Bankkonto'); if (b < 1900 || b > 1999) throw new ValidationError('Välj ett bankkonto (19xx)'); return b; };
const amt = (input: Record<string, unknown>, k: string, label: string, required = true) => { const s = str(input, k); if (!s) { if (required) throw new ValidationError(`Ange ${label}`); return 0; } const a = parseAmount(s); if (a == null || a < 0 || (required && a === 0)) throw new ValidationError(`Ogiltigt belopp: ${label}`); return a; };
const past = (input: Record<string, unknown>, k: string, label: string) => { const d = date(input, k, label); if (d > today()) throw new ValidationError('Datum framåt i tiden'); return d; };
const kr = (o: number) => (o / 100).toFixed(2).replace('.', ',');
const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const newCode = () => Array.from({ length: 8 }, (_, i) => (i === 4 ? '-' : '') + ALPHA[randomInt(ALPHA.length)]).join('');
type Booking = { id: number; room: string; day: string; slot: string; customer: string; players: number; gross: number; net: number; voucher: number | null; status: string; paid_on: string };
const BCOLS = sql`b.id, r.name AS room, to_char(b.day,'YYYY-MM-DD') AS day, b.slot, b.customer, b.players, b.gross::float8 AS gross, b.net::float8 AS net, b.voucher, b.status, to_char(b.paid_on,'YYYY-MM-DD') AS paid_on`;
type Voucher = { id: number; code: string; gross: number; left_gross: number; net_left: number; sold_on: string; expired_on: string | null };
const VCOLS = sql`id, code, gross::float8 AS gross, left_gross::float8 AS left_gross, net_left::float8 AS net_left, to_char(sold_on,'YYYY-MM-DD') AS sold_on, to_char(expired_on,'YYYY-MM-DD') AS expired_on`;
const bookingFor = async (tx: Tx, companyId: number, id: number) => {
  const [b] = await tx<Booking[]>`SELECT ${BCOLS} FROM ex_bookings b JOIN ex_rooms r ON r.id = b.room_id WHERE b.id = ${id} AND b.company_id = ${companyId} FOR UPDATE OF b`;
  if (!b) throw new NotFoundError('Bokningen finns inte'); if (b.status !== 'booked') throw new ConflictError('Bokningen är redan spelad eller avbokad'); return b;
};

export async function overview(companyId: number) {
  const t = today(), from = `${t.slice(0, 7)}-01`, days = Number(t.slice(8));
  const [rooms, bookings, vouchers, packages] = await Promise.all([
    sql<{ id: number; name: string; slots_per_week: number; played: number; cancelled: number; revenue: number }[]>`SELECT r.id, r.name, r.slots_per_week,
      (SELECT count(*) FROM ex_bookings b WHERE b.room_id = r.id AND b.status = 'played' AND b.day >= ${from})::int AS played,
      (SELECT count(*) FROM ex_bookings b WHERE b.room_id = r.id AND b.status = 'cancelled' AND b.day >= ${from})::int AS cancelled,
      coalesce((SELECT sum(net) FROM ex_bookings b WHERE b.room_id = r.id AND b.status = 'played' AND b.day >= ${from}),0)::float8 AS revenue
      FROM ex_rooms r WHERE r.company_id = ${companyId} ORDER BY r.name`,
    sql<Booking[]>`SELECT ${BCOLS} FROM ex_bookings b JOIN ex_rooms r ON r.id = b.room_id WHERE b.company_id = ${companyId} AND (b.status = 'booked' OR b.day >= ${addDays(t, -14)})
      ORDER BY b.day, b.slot LIMIT 200`,
    sql<Voucher[]>`SELECT ${VCOLS} FROM ex_vouchers WHERE company_id = ${companyId} AND (left_gross > 0 AND expired_on IS NULL OR sold_on >= ${addDays(t, -60)}) ORDER BY sold_on DESC, id DESC LIMIT 100`,
    sql<{ id: number; customer: string; day: string; activity: number; food: number }[]>`SELECT id, customer, to_char(day,'YYYY-MM-DD') AS day, activity::float8 AS activity, food::float8 AS food FROM ex_packages WHERE company_id = ${companyId} ORDER BY day DESC LIMIT 20`,
  ]);
  return { packages, rooms: rooms.map((r) => ({ ...r, utilisation: utilisation(r.played, r.slots_per_week, days) })),
    bookings: bookings.map((b) => ({ ...b, due: b.status === 'booked' && b.day < t })),
    vouchers: vouchers.map((v) => ({ ...v, expires: voucherExpires(v.sold_on), overdue: !v.expired_on && v.left_gross > 0 && voucherExpires(v.sold_on) < t })) };
}

export async function addRoom(actor: Actor, input: Record<string, unknown>) {
  const name = str(input, 'name', { required: true, label: 'Rum', max: 100 }); const slots = int(input, 'slots_per_week', 'Pass per vecka'); if (slots < 1 || slots > 500) throw new ValidationError('Ange pass per vecka (1–500)');
  const [ins] = await sql<{ id: number }[]>`INSERT INTO ex_rooms (company_id, name, slots_per_week) VALUES (${actor.companyId}, ${name}, ${slots}) ON CONFLICT (company_id, name) DO NOTHING RETURNING id`;
  if (!ins) throw new ConflictError(`Det finns redan ett rum som heter ${name}`);
  await auditBy(sql, actor, 'add_room', 'ex_room', ins.id, { slots });
  return name;
}

/** Bokning av ett pass: betalas i förskott med bank eller presentkort; passet kan ligga framåt i tiden */
export async function book(actor: Actor, input: Record<string, unknown>) {
  const roomId = int(input, 'room_id', 'Rum'); const d = date(input, 'day', 'Speldag'); const slot = parseSlot(str(input, 'slot')); if (!slot) throw new ValidationError('Ange tiden som TT:MM');
  const customer = str(input, 'customer', { required: true, label: 'Kund', max: 200 }); const players = int(input, 'players', 'Spelare'); if (players < 1 || players > 50) throw new ValidationError('Ange antal spelare (1–50)');
  const gross = amt(input, 'gross', 'priset inklusive moms'); const code = str(input, 'code', { max: 20 }).toUpperCase(); const paidOn = past(input, 'paid_on', 'Betald'); const bank = code ? 1930 : bankOf(input);
  if (d < paidOn) throw new ValidationError('Speldagen är före betalningen');
  return sql.begin(async (tx) => {
    const [room] = await tx<{ name: string }[]>`SELECT name FROM ex_rooms WHERE id = ${roomId} AND company_id = ${actor.companyId}`; if (!room) throw new NotFoundError('Rummet finns inte');
    let v: Voucher | undefined;
    if (code) { [v] = await tx<Voucher[]>`SELECT ${VCOLS} FROM ex_vouchers WHERE company_id = ${actor.companyId} AND code = ${code} FOR UPDATE`;
      if (!v) throw new NotFoundError('Presentkortet finns inte'); if (paidOn < v.sold_on) throw new ValidationError(`Presentkortet såldes ${v.sold_on}`); if (v.expired_on || voucherExpires(v.sold_on) < paidOn) throw new ConflictError(`Presentkortet gick ut ${voucherExpires(v.sold_on)}`);
      if (gross > v.left_gross) throw new ConflictError(`Presentkortet har ${kr(v.left_gross)} kr kvar`); }
    const r = bookingLines(gross, bank, v ? voucherPart(gross, v.left_gross, v.net_left) : undefined);
    const [ins] = await tx<{ id: number }[]>`INSERT INTO ex_bookings (company_id, room_id, day, slot, customer, players, gross, net, voucher, paid_on) VALUES (${actor.companyId}, ${roomId}, ${d}, ${slot}, ${customer}, ${players}, ${gross}, ${r.net}, ${v?.id ?? null}, ${paidOn})
      ON CONFLICT (room_id, day, slot) WHERE status <> 'cancelled' DO NOTHING RETURNING id`;
    if (!ins) throw new ConflictError(`${room.name} är redan bokat ${d} ${slot}`);
    if (v) await tx`UPDATE ex_vouchers SET left_gross = left_gross - ${gross}, net_left = net_left - ${r.net} WHERE id = ${v.id}`;
    await ensure(tx, actor.companyId, r.lines);
    const vo = await createVoucher(tx, { actor, date: paidOn, description: `Bokning ${room.name} ${d} ${slot}: ${customer}${v ? ` (presentkort ${v.code})` : ''}`, lines: fromSigned(r.lines), sourceType: 'experience_booking', sourceId: ins.id });
    await tx`UPDATE ex_bookings SET voucher_id = ${vo.id} WHERE id = ${ins.id}`;
    await auditBy(tx, actor, 'book', 'ex_booking', ins.id, { gross, voucher: v?.id ?? null });
    return r.vat;
  });
}

export async function play(actor: Actor, id: number) {
  return sql.begin(async (tx) => {
    const b = await bookingFor(tx, actor.companyId, id); if (b.day > today()) throw new ConflictError(`Passet spelas ${b.day}`);
    const l = playLines(b.net); await ensure(tx, actor.companyId, l);
    await createVoucher(tx, { actor, date: b.day, description: `Spelat ${b.room} ${b.day} ${b.slot}: ${b.customer}`, lines: fromSigned(l), sourceType: 'experience_play', sourceId: id });
    await tx`UPDATE ex_bookings SET status = 'played' WHERE id = ${id}`;
    await auditBy(tx, actor, 'play', 'ex_booking', id, { net: b.net });
    return b.net;
  });
}

/** Avbokning: bankbetald bokning återbetalas med avdrag för avgiften; presentkortsbokning går tillbaka till kortet */
export async function cancel(actor: Actor, id: number, input: Record<string, unknown>) {
  const fee = amt(input, 'fee', 'avbokningsavgiften', false); const bank = bankOf(input);
  return sql.begin(async (tx) => {
    const b = await bookingFor(tx, actor.companyId, id); const d = today();
    if (b.voucher) {
      if (fee) throw new ValidationError('Presentkortsbokningar avbokas utan avgift – värdet går tillbaka till kortet');
      const l = returnToVoucherLines(b.net); await ensure(tx, actor.companyId, l);
      await createVoucher(tx, { actor, date: d, description: `Avbokning ${b.room} ${b.day} ${b.slot}: ${b.customer} (tillbaka till presentkort)`, lines: fromSigned(l), sourceType: 'experience_cancel', sourceId: id });
      await tx`UPDATE ex_vouchers SET left_gross = left_gross + ${b.gross}, net_left = net_left + ${b.net}, expired_on = NULL WHERE id = ${b.voucher} AND company_id = ${actor.companyId}`;
      await tx`UPDATE ex_bookings SET status = 'cancelled', refund = 0 WHERE id = ${id}`;
      await auditBy(tx, actor, 'cancel', 'ex_booking', id, { voucher: b.voucher });
      return 0;
    }
    if (fee > b.gross) throw new ValidationError('Avgiften är större än betalningen');
    const r = cancelLines(b.gross, b.net, b.gross - fee, bank); await ensure(tx, actor.companyId, r.lines);
    await createVoucher(tx, { actor, date: d, description: `Avbokning ${b.room} ${b.day} ${b.slot}: ${b.customer}${fee ? ` (avgift ${kr(fee)} kr)` : ''}`, lines: fromSigned(r.lines), sourceType: 'experience_cancel', sourceId: id });
    await tx`UPDATE ex_bookings SET status = 'cancelled', refund = ${b.gross - fee} WHERE id = ${id}`;
    await auditBy(tx, actor, 'cancel', 'ex_booking', id, { fee });
    return b.gross - fee;
  });
}

export async function sellVoucher(actor: Actor, input: Record<string, unknown>) {
  const gross = amt(input, 'gross', 'värdet inklusive moms'); const d = past(input, 'sold_on', 'Såld'); const bank = bankOf(input);
  return sql.begin(async (tx) => {
    const r = voucherLines(gross, bank);
    let ins: { id: number; code: string } | undefined;
    for (let i = 0; i < 5 && !ins; i++) [ins] = await tx<{ id: number; code: string }[]>`INSERT INTO ex_vouchers (company_id, code, gross, left_gross, net_left, sold_on) VALUES (${actor.companyId}, ${newCode()}, ${gross}, ${gross}, ${r.net}, ${d})
      ON CONFLICT (company_id, code) DO NOTHING RETURNING id, code`;
    if (!ins) throw new ConflictError('Kunde inte skapa en unik kod – försök igen');
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `Presentkort ${ins.code}`, lines: fromSigned(r.lines), sourceType: 'experience_voucher', sourceId: ins.id });
    await tx`UPDATE ex_vouchers SET voucher_id = ${v.id} WHERE id = ${ins.id}`;
    await auditBy(tx, actor, 'sell_voucher', 'ex_voucher', ins.id, { gross });
    return ins.code;
  });
}

/** Utgånget presentkort: kvarvarande värde (netto, momsen är redan redovisad) intäktsförs */
export async function expire(actor: Actor, id: number) {
  return sql.begin(async (tx) => {
    const [v] = await tx<Voucher[]>`SELECT ${VCOLS} FROM ex_vouchers WHERE id = ${id} AND company_id = ${actor.companyId} FOR UPDATE`;
    if (!v) throw new NotFoundError('Presentkortet finns inte'); if (v.expired_on || v.left_gross <= 0) throw new ConflictError('Presentkortet är redan förbrukat eller avslutat');
    const ends = voucherExpires(v.sold_on); if (ends >= today()) throw new ConflictError(`Presentkortet gäller till ${ends}`);
    const l = expireLines(v.net_left);
    if (l.length) { await ensure(tx, actor.companyId, l); await createVoucher(tx, { actor, date: ends, description: `Utgånget presentkort ${v.code}`, lines: fromSigned(l), sourceType: 'experience_expiry', sourceId: id }); }
    await tx`UPDATE ex_vouchers SET expired_on = ${ends}, left_gross = 0, net_left = 0 WHERE id = ${id}`;
    await auditBy(tx, actor, 'expire', 'ex_voucher', id, { net: v.net_left });
    return v.net_left;
  });
}

/** Företagspaket efter genomfört event: aktivitet 25 % och mat 12 % på samma faktura */
export async function pack(actor: Actor, input: Record<string, unknown>) {
  const customer = str(input, 'customer', { required: true, label: 'Företag', max: 200 }); const activity = amt(input, 'activity', 'aktiviteten inklusive moms', false), food = amt(input, 'food', 'maten inklusive moms', false);
  if (!activity && !food) throw new ValidationError('Ange aktivitet eller mat'); const d = past(input, 'day', 'Eventdag');
  return sql.begin(async (tx) => {
    const r = packageLines(activity, food);
    const [ins] = await tx<{ id: number }[]>`INSERT INTO ex_packages (company_id, customer, day, activity, food) VALUES (${actor.companyId}, ${customer}, ${d}, ${activity}, ${food}) RETURNING id`;
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `Företagspaket ${customer}`, lines: fromSigned(r.lines), sourceType: 'experience_package', sourceId: ins.id });
    await tx`UPDATE ex_packages SET voucher_id = ${v.id} WHERE id = ${ins.id}`;
    await auditBy(tx, actor, 'package', 'ex_package', ins.id, { activity, food });
    return r.vat;
  });
}

/** Att göra: pass som passerat utan att markeras spelade eller avbokade */
export async function todoCount(companyId: number) {
  const [r] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM ex_bookings WHERE company_id = ${companyId} AND status = 'booked' AND day < ${today()}`; return r.n;
}
