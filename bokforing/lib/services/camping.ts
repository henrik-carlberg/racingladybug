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
import { ACCOUNTS, KIND_LABELS, UNPAID_WARN_DAYS, cancelLines, daysBetween, earnedBy, paymentLines, powerLines, recognizeLines, stayPrice, vatIn, type Kind } from '@/lib/camping';

const NAMES: Record<number, string> = { [ACCOUNTS.advance]: 'Förskott campingbokningar', [ACCOUNTS.lodging]: 'Logi camping och stugor, 12 % moms', [ACCOUNTS.power]: 'Elförsäljning camping, 25 % moms',
  [ACCOUNTS.cancelFee]: 'Avbokningsavgifter (utanför momsen)', [ACCOUNTS.vat12]: 'Utgående moms 12 %', [ACCOUNTS.vat25]: 'Utgående moms 25 %', [ACCOUNTS.receivable]: 'Kundfordringar' };
const ensure = async (tx: Tx, companyId: number, lines: { account: number }[]) => { for (const l of lines) if (NAMES[l.account]) await tx`INSERT INTO accounts (company_id, number, name) VALUES (${companyId}, ${l.account}, ${NAMES[l.account]}) ON CONFLICT DO NOTHING`; };
const bankOf = (input: Record<string, unknown>) => { const b = int(input, 'bank_account', 'Bankkonto'); if (b < 1900 || b > 1999) throw new ValidationError('Välj ett bankkonto (19xx)'); return b; };

type Booking = { id: number; unit_id: number; code: string; kind: Kind; guest: string; arrive: string; depart: string; gross: number; net: number; vat: number; paid_on: string | null; recognized: number; cancelled_on: string | null; fee: number };
const B = sql`k.id, k.unit_id, u.code, u.kind, k.guest, to_char(k.arrive,'YYYY-MM-DD') AS arrive, to_char(k.depart,'YYYY-MM-DD') AS depart, k.gross::float8 AS gross, k.net::float8 AS net, k.vat::float8 AS vat,
  to_char(k.paid_on,'YYYY-MM-DD') AS paid_on, k.recognized::float8 AS recognized, to_char(k.cancelled_on,'YYYY-MM-DD') AS cancelled_on, k.fee::float8 AS fee`;

export async function overview(companyId: number) {
  const [units, bookings, power] = await Promise.all([
    sql<{ id: number; code: string; kind: Kind; price: number }[]>`SELECT id, code, kind, price::float8 AS price FROM camp_units WHERE company_id = ${companyId} ORDER BY code`,
    sql<Booking[]>`SELECT ${B} FROM camp_bookings k JOIN camp_units u ON u.id = k.unit_id WHERE k.company_id = ${companyId} ORDER BY k.cancelled_on NULLS FIRST, k.arrive, k.id`,
    sql<{ booking_id: number; reading_to: number; net: number; vat: number; read_on: string }[]>`SELECT booking_id, reading_to, net::float8 AS net, vat::float8 AS vat, to_char(read_on,'YYYY-MM-DD') AS read_on FROM camp_power WHERE company_id = ${companyId} ORDER BY id`,
  ]);
  const t = today(), warn = addDays(t, UNPAID_WARN_DAYS);
  const rows = bookings.map((b) => {
    const readings = power.filter((p) => p.booking_id === b.id);
    return { ...b, nights: daysBetween(b.arrive, b.depart), earned: b.paid_on && !b.cancelled_on ? earnedBy({ arrive: b.arrive, depart: b.depart, net: b.net, date: t }) : 0,
      unpaidSoon: !b.paid_on && !b.cancelled_on && b.arrive <= warn && b.depart > t, lastReading: readings.length ? readings[readings.length - 1].reading_to : null, power: readings.reduce((s, p) => s + p.net + p.vat, 0) };
  });
  return {
    units: units.map((u) => ({ ...u, label: KIND_LABELS[u.kind] })), bookings: rows,
    deferred: rows.filter((b) => b.paid_on && !b.cancelled_on).reduce((s, b) => s + b.net - b.recognized, 0),
  };
}

export async function addUnit(actor: Actor, input: Record<string, unknown>) {
  const code = str(input, 'code', { required: true, label: 'Plats', max: 40 });
  const kind = str(input, 'kind') as Kind;
  if (!['pitch', 'cabin', 'season'].includes(kind)) throw new ValidationError('Välj typ');
  const price = parseAmount(str(input, 'price'));
  if (price == null || price <= 0) throw new ValidationError('Ange priset inklusive moms');
  const r = await sql<{ id: number }[]>`INSERT INTO camp_units (company_id, code, kind, price) VALUES (${actor.companyId}, ${code}, ${kind}, ${price}) ON CONFLICT (company_id, code) DO NOTHING RETURNING id`;
  if (!r.length) throw new ConflictError('Platsen finns redan');
  await auditBy(sql, actor, 'create', 'camp_unit', r[0].id, { kind, price });
}

/** Bokning (obetald). Krockar med andra aktiva bokningar på samma plats stoppas. */
export async function book(actor: Actor, unitId: number, input: Record<string, unknown>) {
  const guest = str(input, 'guest', { required: true, label: 'Gäst', max: 200 });
  const arrive = date(input, 'arrive', 'Ankomst'), depart = date(input, 'depart', 'Avresa');
  if (depart <= arrive) throw new ValidationError('Avresan måste vara efter ankomsten');
  const nights = daysBetween(arrive, depart);
  if (nights > 366) throw new ValidationError('Högst ett år');
  return sql.begin(async (tx) => {
    const [u] = await tx<{ code: string; kind: Kind; price: number }[]>`SELECT code, kind, price::float8 AS price FROM camp_units WHERE id = ${unitId} AND company_id = ${actor.companyId} FOR UPDATE`;
    if (!u) throw new NotFoundError('Platsen');
    const clash = await tx`SELECT 1 FROM camp_bookings WHERE unit_id = ${unitId} AND cancelled_on IS NULL AND arrive < ${depart} AND depart > ${arrive} LIMIT 1`;
    if (clash.length) throw new ConflictError('Platsen är redan bokad de datumen');
    const gross = stayPrice(u.kind, u.price, nights), vat = vatIn(gross, 12);
    const [b] = await tx<{ id: number }[]>`INSERT INTO camp_bookings (company_id, unit_id, guest, arrive, depart, gross, net, vat) VALUES (${actor.companyId}, ${unitId}, ${guest}, ${arrive}, ${depart}, ${gross}, ${gross - vat}, ${vat}) RETURNING id`;
    await auditBy(tx, actor, 'create', 'camp_booking', b.id, { unit: u.code, gross });
    return gross;
  });
}

const lock = async (tx: Tx, actor: Actor, id: number) => {
  const [b] = await tx<Booking[]>`SELECT ${B} FROM camp_bookings k JOIN camp_units u ON u.id = k.unit_id WHERE k.id = ${id} AND k.company_id = ${actor.companyId} FOR UPDATE OF k`;
  if (!b) throw new NotFoundError('Bokningen');
  return b;
};

/** Förskottsbetalning: momsen redovisas nu, nettot är skuld tills nätterna passerat */
export async function pay(actor: Actor, id: number, input: Record<string, unknown>) {
  const d = date(input, 'date', 'Datum'); const bank = bankOf(input);
  if (d > today()) throw new ValidationError('Datum framåt i tiden');
  return sql.begin(async (tx) => {
    const b = await lock(tx, actor, id);
    if (b.cancelled_on) throw new ConflictError('Bokningen är avbokad');
    if (b.paid_on) throw new ConflictError('Bokningen är redan betald');
    if (d < addDays(b.arrive, -366)) throw new ValidationError('Datum mer än ett år före ankomsten');
    const r = paymentLines(b.gross, bank);
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `Förskott ${b.code} ${b.arrive}–${b.depart}: ${b.guest}`, lines: fromSigned(r.lines), sourceType: 'camp_booking', sourceId: id });
    await tx`UPDATE camp_bookings SET paid_on = ${d}, voucher_id = ${v.id} WHERE id = ${id}`;
    await auditBy(tx, actor, 'paid', 'camp_booking', id, { gross: b.gross });
    return r.vat;
  });
}

/** Intäktsför nätter som passerat */
export async function recognize(actor: Actor, id: number, input: Record<string, unknown>) {
  const d = date(input, 'date', 'Datum');
  if (d > today()) throw new ValidationError('Nätter kan inte intäktsföras i förväg');
  return sql.begin(async (tx) => {
    const b = await lock(tx, actor, id);
    if (!b.paid_on || b.cancelled_on) throw new ValidationError('Bara betalda, aktiva bokningar kan intäktsföras');
    const target = earnedBy({ arrive: b.arrive, depart: b.depart, net: b.net, date: d });
    const diff = target - b.recognized;
    if (diff <= 0) throw new ValidationError('Inga nya nätter att intäktsföra');
    const lines = recognizeLines(diff);
    await ensure(tx, actor.companyId, lines);
    await createVoucher(tx, { actor, date: d, description: `Logi ${b.code}: ${b.guest}`, lines: fromSigned(lines), sourceType: 'camp_recognize', sourceId: id });
    await tx`UPDATE camp_bookings SET recognized = ${target} WHERE id = ${id}`;
    await auditBy(tx, actor, 'recognize', 'camp_booking', id, { diff });
    return diff;
  });
}

/** Avbokning före ankomst. Betald bokning: avgiften behålls utan moms, resten betalas tillbaka. */
export async function cancel(actor: Actor, id: number, input: Record<string, unknown>) {
  const d = date(input, 'date', 'Datum');
  if (d > today()) throw new ValidationError('Datum framåt i tiden');
  const fee = str(input, 'fee') ? parseAmount(str(input, 'fee')) : 0;
  if (fee == null || fee < 0) throw new ValidationError('Ogiltig avbokningsavgift');
  return sql.begin(async (tx) => {
    const b = await lock(tx, actor, id);
    if (b.cancelled_on) throw new ConflictError('Bokningen är redan avbokad');
    if (d >= b.arrive || today() >= b.arrive) throw new ValidationError('Vistelsen har börjat – avbokning går bara före ankomst');
    if (b.recognized) throw new ConflictError('Nätter är redan intäktsförda');
    if (b.paid_on && d < b.paid_on) throw new ValidationError('Datum före inbetalningen');
    if (!b.paid_on) {
      if (fee) throw new ValidationError('En obetald bokning har inget förskott att behålla avgift från');
      await tx`UPDATE camp_bookings SET cancelled_on = ${d} WHERE id = ${id}`;
      await auditBy(tx, actor, 'cancel', 'camp_booking', id, {});
      return 0;
    }
    if (fee > b.gross) throw new ValidationError('Avgiften är större än förskottet');
    const bank = bankOf(input);
    const r = cancelLines({ net: b.net, vat: b.vat, recognized: b.recognized, fee, bank });
    await ensure(tx, actor.companyId, r.lines);
    await createVoucher(tx, { actor, date: d, description: `Avbokning ${b.code}: ${b.guest}`, lines: fromSigned(r.lines), sourceType: 'camp_cancel', sourceId: id });
    await tx`UPDATE camp_bookings SET cancelled_on = ${d}, fee = ${fee} WHERE id = ${id}`;
    await auditBy(tx, actor, 'cancel', 'camp_booking', id, { fee, refund: r.refund });
    return r.refund;
  });
}

/** Elavläsning för säsongsplats: från förra avläsningen till nu */
export async function readPower(actor: Actor, id: number, input: Record<string, unknown>) {
  const d = date(input, 'date', 'Datum');
  if (d > today()) throw new ValidationError('Datum framåt i tiden');
  const to = int(input, 'reading_to', 'Mätarställning');
  const kwhPrice = parseAmount(str(input, 'kwh_price'));
  if (kwhPrice == null || kwhPrice <= 0) throw new ValidationError('Ange pris per kWh exklusive moms');
  return sql.begin(async (tx) => {
    const b = await lock(tx, actor, id);
    if (b.kind !== 'season') throw new ValidationError('El mäts bara för säsongsplatser');
    if (b.cancelled_on) throw new ConflictError('Bokningen är avbokad');
    const [last] = await tx<{ reading_to: number }[]>`SELECT reading_to FROM camp_power WHERE booking_id = ${id} ORDER BY id DESC LIMIT 1`;
    const from = last ? last.reading_to : int(input, 'reading_from', 'Startställning');
    if (from < 0 || to <= from) throw new ValidationError(`Mätarställningen måste vara högre än ${from}`);
    if (to - from > 100000) throw new ValidationError('Orimligt stor förbrukning');
    const r = powerLines({ from, to, kwhPrice });
    await ensure(tx, actor.companyId, r.lines);
    const [p] = await tx<{ id: number }[]>`INSERT INTO camp_power (company_id, booking_id, reading_from, reading_to, kwh_price, net, vat, read_on) VALUES (${actor.companyId}, ${id}, ${from}, ${to}, ${kwhPrice}, ${r.net}, ${r.vat}, ${d}) RETURNING id`;
    const v = await createVoucher(tx, { actor, date: d, description: `El ${b.code} ${from}–${to} (${r.kwh} kWh): ${b.guest}`, lines: fromSigned(r.lines), sourceType: 'camp_power', sourceId: p.id });
    await tx`UPDATE camp_power SET voucher_id = ${v.id} WHERE id = ${p.id}`;
    await auditBy(tx, actor, 'power', 'camp_booking', id, { kwh: r.kwh, net: r.net });
    return { kwh: r.kwh, total: r.net + r.vat };
  });
}

/** Att göra: obetalda bokningar med ankomst inom 7 dagar */
export async function todoCount(companyId: number) {
  return (await overview(companyId)).bookings.filter((b) => b.unpaidSoon).length;
}
