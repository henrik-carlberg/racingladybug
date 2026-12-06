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
import { ACCOUNTS, VACC_WARN_DAYS, cardLines, monthlyLines, nights, slice, stayLines, useLines, vaccinatedFor } from '@/lib/pet-boarding';

const NAMES: Record<number, string> = { [ACCOUNTS.boarding]: 'Djurpensionat, 25 % moms', [ACCOUNTS.daycare]: 'Djurdagis, 25 % moms', [ACCOUNTS.cardAdvance]: 'Förskott klippkort djurdagis', [ACCOUNTS.vat]: 'Utgående moms 25 %', [ACCOUNTS.receivable]: 'Kundfordringar' };
const ensure = async (tx: Tx, companyId: number, lines: { account: number }[]) => { for (const l of lines) if (NAMES[l.account]) await tx`INSERT INTO accounts (company_id, number, name) VALUES (${companyId}, ${l.account}, ${NAMES[l.account]}) ON CONFLICT DO NOTHING`; };
const bankOf = (input: Record<string, unknown>) => { const b = int(input, 'bank_account', 'Bankkonto'); if (b < 1900 || b > 1999) throw new ValidationError('Välj ett bankkonto (19xx)'); return b; };
const amt = (input: Record<string, unknown>, k: string, label: string, required = true) => { const s = str(input, k); if (!s) { if (required) throw new ValidationError(`Ange ${label}`); return 0; } const a = parseAmount(s); if (a == null || a < 0 || (required && a === 0)) throw new ValidationError(`Ogiltigt belopp: ${label}`); return a; };
const past = (input: Record<string, unknown>, k: string, label: string) => { const d = date(input, k, label); if (d > today()) throw new ValidationError('Datum framåt i tiden'); return d; };

type Pet = { id: number; owner: string; name: string; vaccinated_until: string | null; monthly: number | null };
type Stay = { id: number; pet_id: number; name: string; owner: string; vaccinated_until: string | null; arrive: string; depart: string; nightly: number; checked_in_on: string | null; checked_out_on: string | null; cancelled_on: string | null };
type Card = { id: number; pet_id: number; days: number; used: number; gross: number; net: number; vat: number; sold_on: string };
const STAY = sql`s.id, s.pet_id, p.name, p.owner, to_char(p.vaccinated_until,'YYYY-MM-DD') AS vaccinated_until, to_char(s.arrive,'YYYY-MM-DD') AS arrive, to_char(s.depart,'YYYY-MM-DD') AS depart, s.nightly::float8 AS nightly,
  to_char(s.checked_in_on,'YYYY-MM-DD') AS checked_in_on, to_char(s.checked_out_on,'YYYY-MM-DD') AS checked_out_on, to_char(s.cancelled_on,'YYYY-MM-DD') AS cancelled_on`;
const CARD = sql`id, pet_id, days, used, gross::float8 AS gross, net::float8 AS net, vat::float8 AS vat, to_char(sold_on,'YYYY-MM-DD') AS sold_on`;
const isPeriod = (p: string) => /^\d{4}-(0[1-9]|1[0-2])$/.test(p);
const monthEnd = (p: string) => { const [y, m] = p.split('-').map(Number); return `${p}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`; };

export async function overview(companyId: number) {
  const [pets, stays, cards, invoices] = await Promise.all([
    sql<Pet[]>`SELECT id, owner, name, to_char(vaccinated_until,'YYYY-MM-DD') AS vaccinated_until, monthly::float8 AS monthly FROM boarding_pets WHERE company_id = ${companyId} ORDER BY name, id`,
    sql<Stay[]>`SELECT ${STAY} FROM boarding_stays s JOIN boarding_pets p ON p.id = s.pet_id WHERE s.company_id = ${companyId} ORDER BY (s.checked_out_on IS NULL AND s.cancelled_on IS NULL) DESC, s.arrive, s.id LIMIT 300`,
    sql<Card[]>`SELECT ${CARD} FROM boarding_cards WHERE company_id = ${companyId} ORDER BY (used < days) DESC, sold_on DESC, id DESC`,
    sql<{ pet_id: number; period: string }[]>`SELECT pet_id, period FROM boarding_invoices WHERE company_id = ${companyId}`,
  ]);
  const t = today(), warn = addDays(t, VACC_WARN_DAYS);
  const [y, m] = t.split('-').map(Number), prev = m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
  const rows = stays.map((s) => { const open = !s.checked_out_on && !s.cancelled_on;
    return { ...s, open, nights: nights(s.arrive, s.depart), vaccOk: vaccinatedFor(s.vaccinated_until, s.depart), missingVacc: open && s.arrive <= warn && !vaccinatedFor(s.vaccinated_until, s.depart) }; });
  return {
    pets: pets.map((p) => ({ ...p, cards: cards.filter((c) => c.pet_id === p.id), prev, prevInvoiced: invoices.some((i) => i.pet_id === p.id && i.period === prev) })),
    stays: rows, cardDeferred: cards.reduce((s, c) => s + c.net - slice(c.net, c.days, 0, c.used), 0),
  };
}

export async function addPet(actor: Actor, input: Record<string, unknown>) {
  const owner = str(input, 'owner', { required: true, label: 'Ägare', max: 200 });
  const name = str(input, 'name', { required: true, label: 'Djurets namn', max: 100 });
  const vacc = date(input, 'vaccinated_until', 'Vaccinerad till', false) || null;
  const monthly = amt(input, 'monthly', 'månadsabonnemang', false) || null;
  const [r] = await sql<{ id: number }[]>`INSERT INTO boarding_pets (company_id, owner, name, vaccinated_until, monthly) VALUES (${actor.companyId}, ${owner}, ${name}, ${vacc}, ${monthly}) RETURNING id`;
  await auditBy(sql, actor, 'create', 'boarding_pet', r.id, { monthly });
}

const pet = async (tx: Tx, actor: Actor, id: number, lock = false) => {
  const [p] = lock ? await tx<Pet[]>`SELECT id, owner, name, to_char(vaccinated_until,'YYYY-MM-DD') AS vaccinated_until, monthly::float8 AS monthly FROM boarding_pets WHERE id = ${id} AND company_id = ${actor.companyId} FOR UPDATE`
    : await tx<Pet[]>`SELECT id, owner, name, to_char(vaccinated_until,'YYYY-MM-DD') AS vaccinated_until, monthly::float8 AS monthly FROM boarding_pets WHERE id = ${id} AND company_id = ${actor.companyId}`;
  if (!p) throw new NotFoundError('Djuret');
  return p;
};

export async function updateVaccination(actor: Actor, id: number, input: Record<string, unknown>) {
  const until = date(input, 'vaccinated_until', 'Vaccinerad till');
  return sql.begin(async (tx) => {
    await pet(tx, actor, id, true);
    await tx`UPDATE boarding_pets SET vaccinated_until = ${until} WHERE id = ${id}`;
    await auditBy(tx, actor, 'vaccination', 'boarding_pet', id, { until });
  });
}

export async function book(actor: Actor, petId: number, input: Record<string, unknown>) {
  const arrive = date(input, 'arrive', 'Ankomst'), depart = date(input, 'depart', 'Hämtning');
  if (depart <= arrive) throw new ValidationError('Hämtningen måste vara efter ankomsten');
  if (nights(arrive, depart) > 90) throw new ValidationError('Högst 90 nätter');
  const nightly = amt(input, 'nightly', 'pris per natt inklusive moms');
  return sql.begin(async (tx) => {
    const p = await pet(tx, actor, petId, true);
    const clash = await tx`SELECT 1 FROM boarding_stays WHERE pet_id = ${petId} AND cancelled_on IS NULL AND checked_out_on IS NULL AND arrive < ${depart} AND depart > ${arrive} LIMIT 1`;
    if (clash.length) throw new ConflictError('Djuret är redan bokat de datumen');
    const [s] = await tx<{ id: number }[]>`INSERT INTO boarding_stays (company_id, pet_id, arrive, depart, nightly) VALUES (${actor.companyId}, ${petId}, ${arrive}, ${depart}, ${nightly}) RETURNING id`;
    await auditBy(tx, actor, 'create', 'boarding_stay', s.id, { nightly });
    return { total: nightly * nights(arrive, depart), vaccOk: vaccinatedFor(p.vaccinated_until, depart) };
  });
}

const lockStay = async (tx: Tx, actor: Actor, id: number) => {
  const [s] = await tx<Stay[]>`SELECT ${STAY} FROM boarding_stays s JOIN boarding_pets p ON p.id = s.pet_id WHERE s.id = ${id} AND s.company_id = ${actor.companyId} FOR UPDATE OF s`;
  if (!s) throw new NotFoundError('Vistelsen');
  if (s.checked_out_on || s.cancelled_on) throw new ConflictError('Vistelsen är avslutad');
  return s;
};

/** Incheckning kräver giltigt vaccinationsintyg för hela vistelsen */
export async function checkIn(actor: Actor, id: number, input: Record<string, unknown>) {
  const d = past(input, 'date', 'Datum');
  return sql.begin(async (tx) => {
    const s = await lockStay(tx, actor, id);
    if (s.checked_in_on) throw new ConflictError('Djuret är redan incheckat');
    if (d < addDays(s.arrive, -7) || d > s.depart) throw new ValidationError('Incheckningen måste ske i anslutning till den bokade vistelsen');
    if (!vaccinatedFor(s.vaccinated_until, s.depart)) throw new ValidationError(`${s.name} saknar giltigt vaccinationsintyg för hela vistelsen`);
    await tx`UPDATE boarding_stays SET checked_in_on = ${d} WHERE id = ${id}`;
    await auditBy(tx, actor, 'check_in', 'boarding_stay', id, {});
  });
}

/** Hämtning: betalning för nätterna */
export async function checkOut(actor: Actor, id: number, input: Record<string, unknown>) {
  const d = past(input, 'date', 'Datum'); const bank = bankOf(input);
  return sql.begin(async (tx) => {
    const s = await lockStay(tx, actor, id);
    if (!s.checked_in_on) throw new ValidationError('Djuret är inte incheckat');
    if (d < s.checked_in_on) throw new ValidationError('Datum före incheckningen');
    const n = Math.max(1, nights(s.checked_in_on, d > s.depart ? d : s.depart));
    const gross = s.nightly * n;
    const r = stayLines(gross, bank);
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `Pensionat ${s.name} (${s.owner}) ${n} nätter`, lines: fromSigned(r.lines), sourceType: 'boarding_stay', sourceId: id });
    await tx`UPDATE boarding_stays SET checked_out_on = ${d}, voucher_id = ${v.id} WHERE id = ${id}`;
    await auditBy(tx, actor, 'check_out', 'boarding_stay', id, { nights: n, gross });
    return { nights: n, gross, vat: r.vat };
  });
}

export async function cancel(actor: Actor, id: number) {
  return sql.begin(async (tx) => {
    const s = await lockStay(tx, actor, id);
    if (s.checked_in_on) throw new ConflictError('Djuret är redan incheckat');
    await tx`UPDATE boarding_stays SET cancelled_on = ${today()} WHERE id = ${id}`;
    await auditBy(tx, actor, 'cancel', 'boarding_stay', id, {});
  });
}

export async function sellCard(actor: Actor, petId: number, input: Record<string, unknown>) {
  const days = int(input, 'days', 'Antal dagar');
  if (days < 1 || days > 100) throw new ValidationError('1–100 dagar');
  const gross = amt(input, 'gross', 'priset inklusive moms'); const d = past(input, 'date', 'Datum'); const bank = bankOf(input);
  return sql.begin(async (tx) => {
    const p = await pet(tx, actor, petId);
    const r = cardLines(gross, bank);
    const [c] = await tx<{ id: number }[]>`INSERT INTO boarding_cards (company_id, pet_id, days, gross, net, vat, sold_on) VALUES (${actor.companyId}, ${petId}, ${days}, ${gross}, ${r.net}, ${r.vat}, ${d}) RETURNING id`;
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `Klippkort dagis ${days} dagar: ${p.name} (${p.owner})`, lines: fromSigned(r.lines), sourceType: 'boarding_card', sourceId: c.id });
    await tx`UPDATE boarding_cards SET voucher_id = ${v.id} WHERE id = ${c.id}`;
    await auditBy(tx, actor, 'create', 'boarding_card', c.id, { days, gross });
    return r.vat;
  });
}

export async function useCard(actor: Actor, id: number, input: Record<string, unknown>) {
  const d = past(input, 'date', 'Datum');
  return sql.begin(async (tx) => {
    const [c] = await tx<Card[]>`SELECT ${CARD} FROM boarding_cards WHERE id = ${id} AND company_id = ${actor.companyId} FOR UPDATE`;
    if (!c) throw new NotFoundError('Klippkortet');
    if (c.used >= c.days) throw new ConflictError('Klippkortet är förbrukat');
    if (d < c.sold_on) throw new ValidationError('Datum före köpet');
    const p = await pet(tx, actor, c.pet_id);
    if (!vaccinatedFor(p.vaccinated_until, d)) throw new ValidationError(`${p.name} saknar giltigt vaccinationsintyg`);
    const amount = slice(c.net, c.days, c.used, 1);
    const lines = useLines(amount);
    await ensure(tx, actor.companyId, lines);
    await createVoucher(tx, { actor, date: d, description: `Dagisdag ${c.used + 1}/${c.days}: ${p.name}`, lines: fromSigned(lines), sourceType: 'boarding_card_use', sourceId: id });
    await tx`UPDATE boarding_cards SET used = used + 1 WHERE id = ${id}`;
    await auditBy(tx, actor, 'use', 'boarding_card', id, { amount });
    return amount;
  });
}

/** Månadsabonnemang faktureras i efterskott */
export async function invoiceMonth(actor: Actor, petId: number, input: Record<string, unknown>) {
  const period = str(input, 'period');
  if (!isPeriod(period)) throw new ValidationError('Ange månad (ÅÅÅÅ-MM)');
  if (period >= today().slice(0, 7)) throw new ValidationError('Månaden är inte slut än');
  return sql.begin(async (tx) => {
    const p = await pet(tx, actor, petId);
    if (!p.monthly) throw new ValidationError('Djuret har inget månadsabonnemang');
    const l = monthlyLines(p.monthly);
    const ins = await tx<{ id: number }[]>`INSERT INTO boarding_invoices (company_id, pet_id, period, net, vat) VALUES (${actor.companyId}, ${petId}, ${period}, ${p.monthly}, ${l.vat}) ON CONFLICT (pet_id, period) DO NOTHING RETURNING id`;
    if (!ins.length) throw new ConflictError('Månaden är redan fakturerad');
    await ensure(tx, actor.companyId, l.lines);
    const v = await createVoucher(tx, { actor, date: monthEnd(period), description: `Dagisabonnemang ${period}: ${p.name} (${p.owner})`, lines: fromSigned(l.lines), sourceType: 'boarding_invoice', sourceId: ins[0].id });
    await tx`UPDATE boarding_invoices SET voucher_id = ${v.id} WHERE id = ${ins[0].id}`;
    await auditBy(tx, actor, 'invoice', 'boarding_pet', petId, { period });
    return p.monthly + l.vat;
  });
}

/** Att göra: bokade djur (ankomst inom 14 dagar eller pågående) utan giltigt vaccinationsintyg för vistelsen */
export async function todoCount(companyId: number) {
  const [r] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM boarding_stays s JOIN boarding_pets p ON p.id = s.pet_id
    WHERE s.company_id = ${companyId} AND s.checked_out_on IS NULL AND s.cancelled_on IS NULL AND s.arrive <= ${addDays(today(), VACC_WARN_DAYS)}::date
    AND (p.vaccinated_until IS NULL OR p.vaccinated_until < s.depart)`;
  return r.n;
}
