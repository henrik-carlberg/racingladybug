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
import { ACCOUNTS, cancelFee, depositLines, invoiceLines } from '@/lib/conference';

const NAMES: Record<number, string> = { [ACCOUNTS.lodging]: 'Logi i konferenspaket, 12 % moms', [ACCOUNTS.conference]: 'Konferens, 25 % moms', [ACCOUNTS.food]: 'Mat konferens, 12 % moms',
  [ACCOUNTS.drinks]: 'Dryck konferens, 25 % moms', [ACCOUNTS.cancel]: 'Avbokningsavgifter, 25 % moms', [ACCOUNTS.deposit]: 'Mottagna handpenningar, konferens', [ACCOUNTS.vat12]: 'Utgående moms 12 %',
  [ACCOUNTS.vat25]: 'Utgående moms 25 %', [ACCOUNTS.receivable]: 'Kundfordringar' };
const ensure = async (tx: Tx, companyId: number, lines: { account: number }[]) => { for (const l of lines) if (NAMES[l.account]) await tx`INSERT INTO accounts (company_id, number, name) VALUES (${companyId}, ${l.account}, ${NAMES[l.account]}) ON CONFLICT DO NOTHING`; };
const bankOf = (input: Record<string, unknown>) => { const b = int(input, 'bank_account', 'Bankkonto'); if (b < 1900 || b > 1999) throw new ValidationError('Välj ett bankkonto (19xx)'); return b; };
const amt = (input: Record<string, unknown>, k: string, label: string, required = true) => { const s = str(input, k); if (!s) { if (required) throw new ValidationError(`Ange ${label}`); return 0; } const a = parseAmount(s); if (a == null || a < 0 || (required && a === 0)) throw new ValidationError(`Ogiltigt belopp: ${label}`); return a; };
const past = (input: Record<string, unknown>, k: string, label: string) => { const d = date(input, k, label); if (d > today()) throw new ValidationError('Datum framåt i tiden'); return d; };

type Booking = { id: number; customer: string; arrival: string; rooms: number; release_on: string; package_gross: number; lodging_net: number; conf_net: number; deposit: number; dep_vat12: number; dep_vat25: number;
  deposit_paid_on: string | null; final_guests: number | null; counted_on: string | null; fee: number; food: number; drinks: number; invoiced_on: string | null; total: number | null };
const B = sql`id, customer, to_char(arrival,'YYYY-MM-DD') AS arrival, rooms, to_char(release_on,'YYYY-MM-DD') AS release_on, package_gross::float8 AS package_gross, lodging_net::float8 AS lodging_net, conf_net::float8 AS conf_net,
  deposit::float8 AS deposit, dep_vat12::float8 AS dep_vat12, dep_vat25::float8 AS dep_vat25, to_char(deposit_paid_on,'YYYY-MM-DD') AS deposit_paid_on, final_guests, to_char(counted_on,'YYYY-MM-DD') AS counted_on,
  fee::float8 AS fee, food::float8 AS food, drinks::float8 AS drinks, to_char(invoiced_on,'YYYY-MM-DD') AS invoiced_on, total::float8 AS total`;
const lock = async (tx: Tx, actor: Actor, id: number) => {
  const [b] = await tx<Booking[]>`SELECT ${B} FROM conf_bookings WHERE id = ${id} AND company_id = ${actor.companyId} FOR UPDATE`;
  if (!b) throw new NotFoundError('Bokningen');
  if (b.invoiced_on) throw new ConflictError('Bokningen är redan fakturerad');
  return b;
};

export async function overview(companyId: number) {
  const t = today();
  const rows = await sql<Booking[]>`SELECT ${B} FROM conf_bookings WHERE company_id = ${companyId} AND (invoiced_on IS NULL OR invoiced_on >= ${addDays(t, -90)}) ORDER BY (invoiced_on IS NULL) DESC, arrival, id LIMIT 200`;
  return { bookings: rows.map((b) => ({ ...b, overdue: !b.invoiced_on && b.final_guests == null && b.release_on < t })) };
}

export async function createBooking(actor: Actor, input: Record<string, unknown>) {
  const customer = str(input, 'customer', { required: true, label: 'Kund', max: 200 }); const arrival = date(input, 'arrival', 'Ankomst');
  const rooms = int(input, 'rooms', 'Antal rum'); if (rooms < 1 || rooms > 1000) throw new ValidationError('Antal rum ska vara 1–1 000');
  const release = date(input, 'release_on', 'Släppdatum'); if (release > arrival) throw new ValidationError('Släppdatumet ska vara före ankomsten');
  const pkg = amt(input, 'package_gross', 'paketpriset per deltagare inklusive moms');
  const lodging = amt(input, 'lodging_net', 'listpris logi exklusive moms', false), conf = amt(input, 'conf_net', 'listpris konferens exklusive moms', false);
  if (lodging + conf === 0) throw new ValidationError('Ange listpris för logi och/eller konferens så att paketet kan fördelas');
  const [r] = await sql<{ id: number }[]>`INSERT INTO conf_bookings (company_id, customer, arrival, rooms, release_on, package_gross, lodging_net, conf_net)
    VALUES (${actor.companyId}, ${customer}, ${arrival}, ${rooms}, ${release}, ${pkg}, ${lodging}, ${conf}) RETURNING id`;
  await auditBy(sql, actor, 'create', 'conf_booking', r.id, { rooms, pkg });
  return r.id;
}

export async function payDeposit(actor: Actor, id: number, input: Record<string, unknown>) {
  const gross = amt(input, 'deposit', 'handpenningen inklusive moms'); const d = past(input, 'date', 'Betaldatum'); const bank = bankOf(input);
  return sql.begin(async (tx) => {
    const b = await lock(tx, actor, id);
    if (b.deposit_paid_on) throw new ConflictError('Handpenningen är redan betald');
    if (gross > b.rooms * b.package_gross) throw new ValidationError('Handpenningen är större än hela blocket');
    const r = depositLines(gross, b.lodging_net, b.conf_net, bank);
    await ensure(tx, actor.companyId, r.lines);
    await createVoucher(tx, { actor, date: d, description: `Handpenning konferens: ${b.customer}`, lines: fromSigned(r.lines), sourceType: 'conf_deposit', sourceId: id });
    await tx`UPDATE conf_bookings SET deposit = ${gross}, dep_vat12 = ${r.vat12}, dep_vat25 = ${r.vat25}, deposit_paid_on = ${d} WHERE id = ${id}`;
    await auditBy(tx, actor, 'deposit', 'conf_booking', id, { gross });
    return { vat12: r.vat12, vat25: r.vat25 };
  });
}

/** Slutligt antal deltagare: rum som släpps efter släppdatumet debiteras med avbokningsavgift */
export async function finalCount(actor: Actor, id: number, input: Record<string, unknown>) {
  const guests = int(input, 'final_guests', 'Slutligt antal'); const d = past(input, 'date', 'Datum');
  return sql.begin(async (tx) => {
    const b = await lock(tx, actor, id);
    if (b.final_guests != null) throw new ConflictError('Slutligt antal är redan lämnat');
    if (guests < 1 || guests > b.rooms) throw new ValidationError(`Slutligt antal ska vara 1–${b.rooms}`);
    const fee = d > b.release_on ? cancelFee(b.rooms - guests, b.package_gross) : 0;
    await tx`UPDATE conf_bookings SET final_guests = ${guests}, counted_on = ${d}, fee = ${fee} WHERE id = ${id}`;
    await auditBy(tx, actor, 'count', 'conf_booking', id, { guests, fee });
    return fee;
  });
}

export async function invoice(actor: Actor, id: number, input: Record<string, unknown>) {
  const food = amt(input, 'food', 'mat', false), drinks = amt(input, 'drinks', 'dryck', false); const d = past(input, 'date', 'Fakturadatum');
  return sql.begin(async (tx) => {
    const b = await lock(tx, actor, id);
    if (b.final_guests == null) throw new ValidationError('Lämna slutligt antal deltagare först');
    if (b.deposit_paid_on && d < b.deposit_paid_on) throw new ValidationError('Fakturadatum före handpenningen');
    const r = invoiceLines({ guests: b.final_guests, packageGross: b.package_gross, lodgingNet: b.lodging_net, confNet: b.conf_net, food, drinks, fee: b.fee, deposit: b.deposit, depVat12: b.dep_vat12, depVat25: b.dep_vat25 });
    if (r.due < 0) throw new ValidationError('Handpenningen överstiger fakturan – återbetala mellanskillnaden separat');
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `Konferens ${b.arrival}: ${b.customer}`, lines: fromSigned(r.lines), sourceType: 'conf_invoice', sourceId: id });
    await tx`UPDATE conf_bookings SET food = ${food}, drinks = ${drinks}, invoiced_on = ${d}, total = ${r.total}, voucher_id = ${v.id} WHERE id = ${id}`;
    await auditBy(tx, actor, 'invoice', 'conf_booking', id, { total: r.total });
    return { total: r.total, due: r.due };
  });
}

/** Att göra: block förbi släppdatumet utan slutligt antal */
export async function todoCount(companyId: number) {
  const [r] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM conf_bookings WHERE company_id = ${companyId} AND invoiced_on IS NULL AND final_guests IS NULL AND release_on < ${today()}`;
  return r.n;
}
