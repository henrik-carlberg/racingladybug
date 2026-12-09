import 'server-only';
import { sql, type Tx } from '@/lib/db';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors';
import { auditBy } from '@/lib/server/audit';
import { createVoucher } from '@/lib/server/ledger';
import { fromSigned } from '@/lib/ledger-lines';
import { parseAmount } from '@/lib/money';
import { addDays, today } from '@/lib/format';
import type { Actor } from './actor';
import { date, int, str } from './input';
import { monthEndOf } from '@/lib/garden';
import { ACCOUNTS, bookingLines, clipValue, dayLines, daysInMonth, earnedThrough, parseSlot, prepaidLines, recognizeLines, utilisation } from '@/lib/padel';

const NAMES: Record<number, string> = { [ACCOUNTS.court]: 'Banhyra och medlemskap padel, 6 % moms', [ACCOUNTS.course]: 'Kurser och träning padel, 6 % moms', [ACCOUNTS.shop]: 'Butik padel, 25 % moms',
  [ACCOUNTS.cafe]: 'Kafé padel, 12 % moms', [ACCOUNTS.members]: 'Förbetalda medlemskap', [ACCOUNTS.cards]: 'Förbetalda klippkort', [ACCOUNTS.vat6]: 'Utgående moms 6 %', [ACCOUNTS.vat12]: 'Utgående moms 12 %', [ACCOUNTS.vat25]: 'Utgående moms 25 %' };
const ensure = async (tx: Tx, companyId: number, lines: { account: number }[]) => { for (const l of lines) if (NAMES[l.account]) await tx`INSERT INTO accounts (company_id, number, name) VALUES (${companyId}, ${l.account}, ${NAMES[l.account]}) ON CONFLICT DO NOTHING`; };
const bankOf = (input: Record<string, unknown>) => { const b = int(input, 'bank_account', 'Bankkonto'); if (b < 1900 || b > 1999) throw new ValidationError('Välj ett bankkonto (19xx)'); return b; };
const amt = (input: Record<string, unknown>, k: string, label: string, required = true) => { const s = str(input, k); if (!s) { if (required) throw new ValidationError(`Ange ${label}`); return 0; } const a = parseAmount(s); if (a == null || a < 0 || (required && a === 0)) throw new ValidationError(`Ogiltigt belopp: ${label}`); return a; };
const past = (input: Record<string, unknown>, k: string, label: string) => { const d = date(input, k, label); if (d > today()) throw new ValidationError('Datum framåt i tiden'); return d; };
const ym = (d: string) => d.slice(0, 7);
const prevMonth = (m: string) => { const [y, mo] = m.split('-').map(Number); return mo === 1 ? `${y - 1}-12` : `${y}-${String(mo - 1).padStart(2, '0')}`; };
const monthOf = (input: Record<string, unknown>, k: string, label: string) => { const m = str(input, k, { required: true, label, max: 7 }); if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(m)) throw new ValidationError('Ange månaden som ÅÅÅÅ-MM'); return m; };
type Member = { id: number; member: string; start_month: string; months: number; gross: number; net: number; recognized: number };
const MCOLS = sql`id, member, start_month, months, gross::float8 AS gross, net::float8 AS net, recognized::float8 AS recognized`;
type Card = { id: number; member: string; clips: number; used: number; gross: number; net: number; recognized: number; sold_on: string };
const CCOLS = sql`id, member, clips, used, gross::float8 AS gross, net::float8 AS net, recognized::float8 AS recognized, to_char(sold_on,'YYYY-MM-DD') AS sold_on`;

export async function overview(companyId: number) {
  const t = today(), month = ym(t), last = prevMonth(month);
  const [courts, bookings, days, members, cards] = await Promise.all([
    sql<{ id: number; name: string; hours_per_week: number; booked: number }[]>`SELECT c.id, c.name, c.hours_per_week, (SELECT count(*)::int FROM pd_bookings b WHERE b.court_id = c.id AND to_char(b.day,'YYYY-MM') = ${month}) AS booked
      FROM pd_courts c WHERE c.company_id = ${companyId} ORDER BY c.name`,
    sql<{ id: number; court: string; day: string; slot: string; player: string; gross: number; card_id: number | null }[]>`SELECT b.id, c.name AS court, to_char(b.day,'YYYY-MM-DD') AS day, b.slot, b.player, b.gross::float8 AS gross, b.card_id
      FROM pd_bookings b JOIN pd_courts c ON c.id = b.court_id WHERE b.company_id = ${companyId} ORDER BY b.day DESC, b.slot DESC LIMIT 30`,
    sql<{ id: number; day: string; course: number; shop: number; cafe: number }[]>`SELECT id, to_char(day,'YYYY-MM-DD') AS day, course::float8 AS course, shop::float8 AS shop, cafe::float8 AS cafe FROM pd_days WHERE company_id = ${companyId} ORDER BY day DESC LIMIT 14`,
    sql<Member[]>`SELECT ${MCOLS} FROM pd_members WHERE company_id = ${companyId} ORDER BY recognized < net DESC, start_month DESC, id DESC LIMIT 200`,
    sql<Card[]>`SELECT ${CCOLS} FROM pd_cards WHERE company_id = ${companyId} ORDER BY (used < clips) DESC, sold_on DESC, id DESC LIMIT 100`,
  ]);
  return { month, last, courts: courts.map((c) => ({ ...c, pct: utilisation(c.booked, c.hours_per_week, daysInMonth(month)) })), bookings, days,
    members: members.map((m) => ({ ...m, pending: Math.max(0, earnedThrough(m.net, m.start_month, m.months, last) - m.recognized) })), cards };
}

export async function addCourt(actor: Actor, input: Record<string, unknown>) {
  const name = str(input, 'name', { required: true, label: 'Bana', max: 100 }); const hpw = int(input, 'hours_per_week', 'Öppna timmar per vecka'); if (hpw < 1 || hpw > 168) throw new ValidationError('Ange öppna timmar per vecka (1–168)');
  const [ins] = await sql<{ id: number }[]>`INSERT INTO pd_courts (company_id, name, hours_per_week) VALUES (${actor.companyId}, ${name}, ${hpw}) ON CONFLICT (company_id, name) DO NOTHING RETURNING id`;
  if (!ins) throw new ConflictError(`Det finns redan en bana som heter ${name}`);
  await auditBy(sql, actor, 'add_court', 'pd_court', ins.id, { hpw });
  return name;
}

/** Banbokning: betalas direkt (6 %) eller med ett klipp från ett klippkort */
export async function book(actor: Actor, input: Record<string, unknown>) {
  const courtId = int(input, 'court_id', 'Bana'); const d = date(input, 'day', 'Datum'); const slot = parseSlot(str(input, 'slot')); if (!slot) throw new ValidationError('Ange tiden som TT:MM');
  const player = str(input, 'player', { required: true, label: 'Spelare', max: 200 }); const cardId = str(input, 'card_id') ? int(input, 'card_id', 'Klippkort') : 0;
  const paidOn = past(input, 'paid_on', 'Betald');
  return sql.begin(async (tx) => {
    const [c] = await tx<{ name: string }[]>`SELECT name FROM pd_courts WHERE id = ${courtId} AND company_id = ${actor.companyId}`; if (!c) throw new NotFoundError('Banan finns inte');
    let gross = 0, lines, note = '';
    if (cardId) {
      const [k] = await tx<Card[]>`SELECT ${CCOLS} FROM pd_cards WHERE id = ${cardId} AND company_id = ${actor.companyId} FOR UPDATE`;
      if (!k) throw new NotFoundError('Klippkortet finns inte'); if (k.used >= k.clips) throw new ConflictError('Klippkortet är förbrukat'); if (paidOn < k.sold_on) throw new ValidationError(`Klippkortet såldes ${k.sold_on}`);
      const v = clipValue(k.net, k.clips, k.used); lines = recognizeLines(v, ACCOUNTS.cards); note = ` (klipp ${k.used + 1} av ${k.clips}, ${k.member})`;
      await tx`UPDATE pd_cards SET used = used + 1, recognized = recognized + ${v} WHERE id = ${cardId}`;
    } else { gross = amt(input, 'gross', 'banhyran inklusive moms'); lines = bookingLines(gross, bankOf(input)).lines; }
    const [ins] = await tx<{ id: number }[]>`INSERT INTO pd_bookings (company_id, court_id, day, slot, player, gross, card_id) VALUES (${actor.companyId}, ${courtId}, ${d}, ${slot}, ${player}, ${gross}, ${cardId || null})
      ON CONFLICT (court_id, day, slot) DO NOTHING RETURNING id`;
    if (!ins) throw new ConflictError(`${c.name} är redan bokad ${d} ${slot}`);
    await ensure(tx, actor.companyId, lines);
    await createVoucher(tx, { actor, date: paidOn, description: `Banhyra ${c.name} ${d} ${slot}: ${player}${note}`, lines: fromSigned(lines), sourceType: 'padel_booking', sourceId: ins.id });
    await auditBy(tx, actor, 'book', 'pd_booking', ins.id, { gross, card: cardId || null });
    return cardId ? -1 : gross;
  });
}

export async function day(actor: Actor, input: Record<string, unknown>) {
  const course = amt(input, 'course', 'kurser', false), shop = amt(input, 'shop', 'butik', false), cafe = amt(input, 'cafe', 'kafé', false);
  if (!course && !shop && !cafe) throw new ValidationError('Ange dagens försäljning'); const d = past(input, 'day', 'Datum'); const bank = bankOf(input);
  return sql.begin(async (tx) => {
    const r = dayLines({ course, shop, cafe, bank });
    const [ins] = await tx<{ id: number }[]>`INSERT INTO pd_days (company_id, day, course, shop, cafe) VALUES (${actor.companyId}, ${d}, ${course}, ${shop}, ${cafe}) ON CONFLICT (company_id, day) DO NOTHING RETURNING id`;
    if (!ins) throw new ConflictError(`Dagskassan för ${d} är redan bokförd`);
    await ensure(tx, actor.companyId, r.lines);
    await createVoucher(tx, { actor, date: d, description: `Dagskassa padel ${d}`, lines: fromSigned(r.lines), sourceType: 'padel_day', sourceId: ins.id });
    await auditBy(tx, actor, 'day', 'pd_day', ins.id, { course, shop, cafe });
    return r.vat;
  });
}

export async function member(actor: Actor, input: Record<string, unknown>) {
  const name = str(input, 'member', { required: true, label: 'Medlem', max: 200 }); const start = monthOf(input, 'start_month', 'Från månad');
  const months = int(input, 'months', 'Månader'); if (months < 1 || months > 24) throw new ValidationError('Ange antal månader (1–24)');
  const gross = amt(input, 'gross', 'avgiften inklusive moms'); const d = past(input, 'paid_on', 'Betald'); const bank = bankOf(input);
  if (start < ym(d)) throw new ValidationError(`Medlemskapet kan inte börja före betalmånaden ${ym(d)}`);
  return sql.begin(async (tx) => {
    const r = prepaidLines(gross, bank, ACCOUNTS.members);
    const [ins] = await tx<{ id: number }[]>`INSERT INTO pd_members (company_id, member, start_month, months, gross, net) VALUES (${actor.companyId}, ${name}, ${start}, ${months}, ${gross}, ${r.net}) RETURNING id`;
    await ensure(tx, actor.companyId, r.lines);
    await createVoucher(tx, { actor, date: d, description: `Medlemskap ${months} mån från ${start}: ${name}`, lines: fromSigned(r.lines), sourceType: 'padel_member', sourceId: ins.id });
    await auditBy(tx, actor, 'member', 'pd_member', ins.id, { months, gross });
    return r.vat;
  });
}

/** Medlemsavgifterna intäktsförs t.o.m. en avslutad månad */
export async function recognize(actor: Actor, input: Record<string, unknown>) {
  const month = monthOf(input, 'month', 'Månad'); if (month >= ym(today())) throw new ValidationError('Månaden är inte avslutad');
  return sql.begin(async (tx) => {
    const ms = await tx<Member[]>`SELECT ${MCOLS} FROM pd_members WHERE company_id = ${actor.companyId} AND recognized < net ORDER BY id FOR UPDATE`;
    let total = 0;
    for (const m of ms) { const a = earnedThrough(m.net, m.start_month, m.months, month) - m.recognized; if (a <= 0) continue; total += a; await tx`UPDATE pd_members SET recognized = recognized + ${a} WHERE id = ${m.id}`; }
    if (!total) throw new ConflictError(`Inga medlemsavgifter att intäktsföra t.o.m. ${month}`);
    const l = recognizeLines(total, ACCOUNTS.members); await ensure(tx, actor.companyId, l);
    await createVoucher(tx, { actor, date: monthEndOf(month), description: `Medlemsavgifter intäktsförda t.o.m. ${month}`, lines: fromSigned(l), sourceType: 'padel_recognition', sourceId: null });
    await auditBy(tx, actor, 'recognize', 'pd_member', null, { month, total });
    return total;
  });
}

export async function sellCard(actor: Actor, input: Record<string, unknown>) {
  const name = str(input, 'member', { required: true, label: 'Spelare', max: 200 }); const clips = int(input, 'clips', 'Antal klipp'); if (clips < 2 || clips > 100) throw new ValidationError('Ange antal klipp (2–100)');
  const gross = amt(input, 'gross', 'priset inklusive moms'); const d = past(input, 'sold_on', 'Såld'); const bank = bankOf(input);
  return sql.begin(async (tx) => {
    const r = prepaidLines(gross, bank, ACCOUNTS.cards);
    const [ins] = await tx<{ id: number }[]>`INSERT INTO pd_cards (company_id, member, clips, gross, net, sold_on) VALUES (${actor.companyId}, ${name}, ${clips}, ${gross}, ${r.net}, ${d}) RETURNING id`;
    await ensure(tx, actor.companyId, r.lines);
    await createVoucher(tx, { actor, date: d, description: `Klippkort ${clips} klipp: ${name}`, lines: fromSigned(r.lines), sourceType: 'padel_card', sourceId: ins.id });
    await auditBy(tx, actor, 'sell_card', 'pd_card', ins.id, { clips, gross });
    return r.vat;
  });
}

/** Att göra: medlemsavgifter att intäktsföra t.o.m. förra månaden */
export async function todoCount(companyId: number) {
  const last = prevMonth(ym(today()));
  const ms = await sql<Member[]>`SELECT ${MCOLS} FROM pd_members WHERE company_id = ${companyId} AND recognized < net`;
  return ms.some((m) => earnedThrough(m.net, m.start_month, m.months, last) > m.recognized) ? 1 : 0;
}
