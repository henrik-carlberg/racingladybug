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
import { ACCOUNTS, WRITE_OFF_DAYS, addMonths, dayLines, fineLines, finePaidLines, permitEarned, permitLines, permitRecognizeLines, prevMonth, rentLines, rentOf, writeOffLines } from '@/lib/parking-operator';

const NAMES: Record<number, string> = { [ACCOUNTS.income]: 'Parkeringsintäkter, 25 % moms', [ACCOUNTS.fines]: 'Kontrollavgifter (utanför momsen)', [ACCOUNTS.finesReceivable]: 'Fordringar kontrollavgifter',
  [ACCOUNTS.permitAdvance]: 'Förskott månadskort parkering', [ACCOUNTS.vat]: 'Utgående moms 25 %', [ACCOUNTS.rent]: 'Markhyra parkering', [ACCOUNTS.payable]: 'Leverantörsskulder', [ACCOUNTS.writeOff]: 'Konstaterade förluster kontrollavgifter' };
const ensure = async (tx: Tx, companyId: number, lines: { account: number }[]) => { for (const l of lines) if (NAMES[l.account]) await tx`INSERT INTO accounts (company_id, number, name) VALUES (${companyId}, ${l.account}, ${NAMES[l.account]}) ON CONFLICT DO NOTHING`; };
const bankOf = (input: Record<string, unknown>) => { const b = int(input, 'bank_account', 'Bankkonto'); if (b < 1900 || b > 1999) throw new ValidationError('Välj ett bankkonto (19xx)'); return b; };
const amountOf = (input: Record<string, unknown>, k: string, label: string) => { const a = parseAmount(str(input, k)); if (a == null || a <= 0) throw new ValidationError(`Ange ${label}`); return a; };
const pastDate = (input: Record<string, unknown>, k: string, label: string) => { const d = date(input, k, label); if (d > today()) throw new ValidationError('Datum framåt i tiden'); return d; };
const isPeriod = (p: string) => /^\d{4}-(0[1-9]|1[0-2])$/.test(p);

type Area = { id: number; name: string; landowner: string; rent_pct: number };
type Permit = { id: number; area_id: number; holder: string; months: number; start_on: string; gross: number; net: number; vat: number; recognized: number };
type Fine = { id: number; area_id: number; reg: string; issued_on: string; amount: number; paid_on: string | null; written_off_on: string | null };

export async function overview(companyId: number, month: string) {
  const [areas, days, permits, fines, rents] = await Promise.all([
    sql<Area[]>`SELECT id, name, landowner, rent_pct::float8 AS rent_pct FROM parking_areas WHERE company_id = ${companyId} ORDER BY name`,
    sql<{ area_id: number; gross: number; net: number; n: number }[]>`SELECT area_id, sum(gross)::float8 AS gross, sum(net)::float8 AS net, count(*)::int AS n FROM parking_days WHERE company_id = ${companyId} AND to_char(day,'YYYY-MM') = ${month} GROUP BY area_id`,
    sql<Permit[]>`SELECT id, area_id, holder, months, to_char(start_on,'YYYY-MM-DD') AS start_on, gross::float8 AS gross, net::float8 AS net, vat::float8 AS vat, recognized::float8 AS recognized FROM parking_permits WHERE company_id = ${companyId} ORDER BY (recognized < net) DESC, start_on DESC, id DESC LIMIT 300`,
    sql<Fine[]>`SELECT id, area_id, reg, to_char(issued_on,'YYYY-MM-DD') AS issued_on, amount::float8 AS amount, to_char(paid_on,'YYYY-MM-DD') AS paid_on, to_char(written_off_on,'YYYY-MM-DD') AS written_off_on FROM parking_fines WHERE company_id = ${companyId} ORDER BY (paid_on IS NULL AND written_off_on IS NULL) DESC, issued_on DESC, id DESC LIMIT 300`,
    sql<{ area_id: number; rent: number }[]>`SELECT area_id, rent::float8 AS rent FROM parking_rents WHERE company_id = ${companyId} AND period = ${month}`,
  ]);
  const t = today(), old = addDays(t, -WRITE_OFF_DAYS);
  return {
    areas: areas.map((a) => { const d = days.find((x) => x.area_id === a.id); const net = d?.net ?? 0; const r = rents.find((x) => x.area_id === a.id);
      return { ...a, gross: d?.gross ?? 0, net, days: d?.n ?? 0, rent: r ? r.rent : rentOf(net, a.rent_pct), rentBooked: !!r }; }),
    permits: permits.map((p) => ({ ...p, end: addMonths(p.start_on, p.months), earned: permitEarned({ start: p.start_on, months: p.months, net: p.net, date: t }), area: areas.find((a) => a.id === p.area_id)?.name ?? '' })),
    fines: fines.map((f) => ({ ...f, open: !f.paid_on && !f.written_off_on, writable: !f.paid_on && !f.written_off_on && f.issued_on < old, area: areas.find((a) => a.id === f.area_id)?.name ?? '' })),
  };
}

export async function addArea(actor: Actor, input: Record<string, unknown>) {
  const name = str(input, 'name', { required: true, label: 'Område', max: 120 });
  const landowner = str(input, 'landowner', { max: 200 });
  const pct = Number((str(input, 'rent_pct') || '0').replace(',', '.'));
  if (!Number.isFinite(pct) || pct < 0 || pct > 100) throw new ValidationError('Markhyra 0–100 %');
  const r = await sql<{ id: number }[]>`INSERT INTO parking_areas (company_id, name, landowner, rent_pct) VALUES (${actor.companyId}, ${name}, ${landowner}, ${Math.round(pct * 100) / 100}) ON CONFLICT (company_id, name) DO NOTHING RETURNING id`;
  if (!r.length) throw new ConflictError('Området finns redan');
  await auditBy(sql, actor, 'create', 'parking_area', r[0].id, { pct });
}

const area = async (tx: Tx, actor: Actor, id: number) => {
  const [a] = await tx<Area[]>`SELECT id, name, landowner, rent_pct::float8 AS rent_pct FROM parking_areas WHERE id = ${id} AND company_id = ${actor.companyId}`;
  if (!a) throw new NotFoundError('Området');
  return a;
};
const monthLock = (tx: Tx, areaId: number, period: string) => tx`SELECT pg_advisory_xact_lock(hashtext(${`parking:${areaId}:${period}`}))`;

/** P-avgifter för en dag (automat och app), inkl. moms */
export async function bookDay(actor: Actor, areaId: number, input: Record<string, unknown>) {
  const d = pastDate(input, 'day', 'Datum'); const gross = amountOf(input, 'gross', 'dagens P-avgifter'); const bank = bankOf(input);
  return sql.begin(async (tx) => {
    const a = await area(tx, actor, areaId);
    await monthLock(tx, areaId, d.slice(0, 7));
    const rented = await tx`SELECT 1 FROM parking_rents WHERE area_id = ${areaId} AND period = ${d.slice(0, 7)}`;
    if (rented.length) throw new ConflictError('Månaden är redan avräknad mot markägaren');
    const r = dayLines(gross, bank);
    const ins = await tx<{ id: number }[]>`INSERT INTO parking_days (company_id, area_id, day, gross, net, vat) VALUES (${actor.companyId}, ${areaId}, ${d}, ${gross}, ${r.net}, ${r.vat}) ON CONFLICT (area_id, day) DO NOTHING RETURNING id`;
    if (!ins.length) throw new ConflictError('Dagen är redan bokförd för området');
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `P-avgifter ${a.name} ${d}`, lines: fromSigned(r.lines), sourceType: 'parking_day', sourceId: ins[0].id });
    await tx`UPDATE parking_days SET voucher_id = ${v.id} WHERE id = ${ins[0].id}`;
    await auditBy(tx, actor, 'create', 'parking_day', ins[0].id, { gross });
    return r.vat;
  });
}

export async function sellPermit(actor: Actor, areaId: number, input: Record<string, unknown>) {
  const holder = str(input, 'holder', { required: true, label: 'Innehavare', max: 200 });
  const months = int(input, 'months', 'Antal månader');
  if (months < 1 || months > 24) throw new ValidationError('Månadskort 1–24 månader');
  const start = date(input, 'start_on', 'Startdatum'); const gross = amountOf(input, 'gross', 'priset inklusive moms'); const bank = bankOf(input);
  return sql.begin(async (tx) => {
    const a = await area(tx, actor, areaId);
    const r = permitLines(gross, bank);
    const [p] = await tx<{ id: number }[]>`INSERT INTO parking_permits (company_id, area_id, holder, months, start_on, gross, net, vat) VALUES (${actor.companyId}, ${areaId}, ${holder}, ${months}, ${start}, ${gross}, ${r.net}, ${r.vat}) RETURNING id`;
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: start <= today() ? start : today(), description: `Månadskort ${a.name} ${months} mån: ${holder}`, lines: fromSigned(r.lines), sourceType: 'parking_permit', sourceId: p.id });
    await tx`UPDATE parking_permits SET voucher_id = ${v.id} WHERE id = ${p.id}`;
    await auditBy(tx, actor, 'create', 'parking_permit', p.id, { months, gross });
    return r.vat;
  });
}

export async function recognizePermit(actor: Actor, id: number, input: Record<string, unknown>) {
  const d = pastDate(input, 'date', 'Datum');
  return sql.begin(async (tx) => {
    const [p] = await tx<Permit[]>`SELECT id, area_id, holder, months, to_char(start_on,'YYYY-MM-DD') AS start_on, gross::float8 AS gross, net::float8 AS net, vat::float8 AS vat, recognized::float8 AS recognized FROM parking_permits WHERE id = ${id} AND company_id = ${actor.companyId} FOR UPDATE`;
    if (!p) throw new NotFoundError('Månadskortet');
    const target = permitEarned({ start: p.start_on, months: p.months, net: p.net, date: d });
    const diff = target - p.recognized;
    if (diff <= 0) throw new ValidationError('Ingen ny avslutad månad att intäktsföra');
    const lines = permitRecognizeLines(diff);
    await ensure(tx, actor.companyId, lines);
    await createVoucher(tx, { actor, date: d, description: `Månadskort ${p.holder}: intäktsförd del`, lines: fromSigned(lines), sourceType: 'parking_permit_recognize', sourceId: id });
    await tx`UPDATE parking_permits SET recognized = ${target} WHERE id = ${id}`;
    await auditBy(tx, actor, 'recognize', 'parking_permit', id, { diff });
    return diff;
  });
}

export async function issueFine(actor: Actor, areaId: number, input: Record<string, unknown>) {
  const reg = str(input, 'reg', { required: true, label: 'Registreringsnummer', max: 20 }).toUpperCase();
  const d = pastDate(input, 'issued_on', 'Datum'); const amount = amountOf(input, 'amount', 'kontrollavgiften');
  return sql.begin(async (tx) => {
    const a = await area(tx, actor, areaId);
    const [f] = await tx<{ id: number }[]>`INSERT INTO parking_fines (company_id, area_id, reg, issued_on, amount) VALUES (${actor.companyId}, ${areaId}, ${reg}, ${d}, ${amount}) RETURNING id`;
    const lines = fineLines(amount);
    await ensure(tx, actor.companyId, lines);
    const v = await createVoucher(tx, { actor, date: d, description: `Kontrollavgift ${reg} ${a.name}`, lines: fromSigned(lines), sourceType: 'parking_fine', sourceId: f.id });
    await tx`UPDATE parking_fines SET voucher_id = ${v.id} WHERE id = ${f.id}`;
    await auditBy(tx, actor, 'create', 'parking_fine', f.id, { amount });
  });
}

const lockFine = async (tx: Tx, actor: Actor, id: number) => {
  const [f] = await tx<Fine[]>`SELECT id, area_id, reg, to_char(issued_on,'YYYY-MM-DD') AS issued_on, amount::float8 AS amount, to_char(paid_on,'YYYY-MM-DD') AS paid_on, to_char(written_off_on,'YYYY-MM-DD') AS written_off_on FROM parking_fines WHERE id = ${id} AND company_id = ${actor.companyId} FOR UPDATE`;
  if (!f) throw new NotFoundError('Kontrollavgiften');
  if (f.paid_on || f.written_off_on) throw new ConflictError('Kontrollavgiften är redan reglerad');
  return f;
};

export async function finePaid(actor: Actor, id: number, input: Record<string, unknown>) {
  const d = pastDate(input, 'date', 'Datum'); const bank = bankOf(input);
  return sql.begin(async (tx) => {
    const f = await lockFine(tx, actor, id);
    if (d < f.issued_on) throw new ValidationError('Datum före kontrollavgiften');
    const lines = finePaidLines(f.amount, bank);
    await ensure(tx, actor.companyId, lines);
    await createVoucher(tx, { actor, date: d, description: `Betald kontrollavgift ${f.reg}`, lines: fromSigned(lines), sourceType: 'parking_fine_paid', sourceId: id });
    await tx`UPDATE parking_fines SET paid_on = ${d} WHERE id = ${id}`;
    await auditBy(tx, actor, 'paid', 'parking_fine', id, { amount: f.amount });
    return f.amount;
  });
}

/** Avskrivning av kontrollavgift som inte gått att driva in (tidigast efter 90 dagar) */
export async function writeOff(actor: Actor, id: number, input: Record<string, unknown>) {
  const d = pastDate(input, 'date', 'Datum');
  return sql.begin(async (tx) => {
    const f = await lockFine(tx, actor, id);
    if (f.issued_on >= addDays(d, -WRITE_OFF_DAYS)) throw new ValidationError(`Kontrollavgiften kan skrivas av tidigast ${WRITE_OFF_DAYS} dagar efter utfärdandet`);
    const lines = writeOffLines(f.amount);
    await ensure(tx, actor.companyId, lines);
    await createVoucher(tx, { actor, date: d, description: `Avskriven kontrollavgift ${f.reg}`, lines: fromSigned(lines), sourceType: 'parking_fine_writeoff', sourceId: id });
    await tx`UPDATE parking_fines SET written_off_on = ${d} WHERE id = ${id}`;
    await auditBy(tx, actor, 'write_off', 'parking_fine', id, { amount: f.amount });
    return f.amount;
  });
}

/** Markhyra för en avslutad månad: procent av P-avgifterna exkl. moms */
export async function bookRent(actor: Actor, areaId: number, input: Record<string, unknown>) {
  const period = str(input, 'period');
  if (!isPeriod(period)) throw new ValidationError('Ange månad (ÅÅÅÅ-MM)');
  if (period >= today().slice(0, 7)) throw new ValidationError('Månaden är inte slut än');
  return sql.begin(async (tx) => {
    const a = await area(tx, actor, areaId);
    if (!a.rent_pct) throw new ValidationError('Området har ingen markhyra i procent');
    await monthLock(tx, areaId, period);
    const [b] = await tx<{ net: number }[]>`SELECT coalesce(sum(net),0)::float8 AS net FROM parking_days WHERE area_id = ${areaId} AND to_char(day,'YYYY-MM') = ${period}`;
    const rent = rentOf(b.net, a.rent_pct);
    const ins = await tx<{ id: number }[]>`INSERT INTO parking_rents (company_id, area_id, period, base, rent) VALUES (${actor.companyId}, ${areaId}, ${period}, ${b.net}, ${rent}) ON CONFLICT (area_id, period) DO NOTHING RETURNING id`;
    if (!ins.length) throw new ConflictError('Markhyran för månaden är redan bokförd');
    if (rent > 0) {
      const lines = rentLines(rent);
      await ensure(tx, actor.companyId, lines);
      const [y, m] = period.split('-').map(Number);
      const last = `${period}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`;
      const v = await createVoucher(tx, { actor, date: last, description: `Markhyra ${a.name} ${period}${a.landowner ? ` till ${a.landowner}` : ''}`, lines: fromSigned(lines), sourceType: 'parking_rent', sourceId: ins[0].id });
      await tx`UPDATE parking_rents SET voucher_id = ${v.id} WHERE id = ${ins[0].id}`;
    }
    await auditBy(tx, actor, 'rent', 'parking_area', areaId, { period, rent });
    return rent;
  });
}

/** Att göra: förra månadens markhyra som inte bokförts för områden med procenthyra och intäkter */
export async function todoCount(companyId: number) {
  const p = prevMonth(today());
  const [r] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM parking_areas a WHERE a.company_id = ${companyId} AND a.rent_pct > 0
    AND EXISTS (SELECT 1 FROM parking_days d WHERE d.area_id = a.id AND to_char(d.day,'YYYY-MM') = ${p})
    AND NOT EXISTS (SELECT 1 FROM parking_rents r WHERE r.area_id = a.id AND r.period = ${p})`;
  return r.n;
}
