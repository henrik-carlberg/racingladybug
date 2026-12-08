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
import { ACCOUNTS, DEPOSIT_DAYS, PLATFORMS, type PlatformKind, nights, nightsInMonth, occupancy, settleLines, stayLines } from '@/lib/cabin';

const NAMES: Record<number, string> = { [ACCOUNTS.lodging]: 'Stuguthyrning, 12 % moms', [ACCOUNTS.damage]: 'Skadeersättningar, utanför momsen', [ACCOUNTS.deposit]: 'Depositioner från gäster',
  [ACCOUNTS.commission]: 'Inköp av tjänster från annat EU-land, 25 %', [ACCOUNTS.vat12]: 'Utgående moms 12 %', [ACCOUNTS.rcOut]: 'Utgående moms omvänd skattskyldighet, 25 %', [ACCOUNTS.rcIn]: 'Beräknad ingående moms på förvärv från utlandet',
  [ACCOUNTS.commissionSe]: 'Provisioner bokningsplattformar', [ACCOUNTS.inVat]: 'Ingående moms' };
const ensure = async (tx: Tx, companyId: number, lines: { account: number }[]) => { for (const l of lines) if (NAMES[l.account]) await tx`INSERT INTO accounts (company_id, number, name) VALUES (${companyId}, ${l.account}, ${NAMES[l.account]}) ON CONFLICT DO NOTHING`; };
const bankOf = (input: Record<string, unknown>) => { const b = int(input, 'bank_account', 'Bankkonto'); if (b < 1900 || b > 1999) throw new ValidationError('Välj ett bankkonto (19xx)'); return b; };
const amt = (input: Record<string, unknown>, k: string, label: string, required = true) => { const s = str(input, k); if (!s) { if (required) throw new ValidationError(`Ange ${label}`); return 0; } const a = parseAmount(s); if (a == null || a < 0 || (required && a === 0)) throw new ValidationError(`Ogiltigt belopp: ${label}`); return a; };
const past = (input: Record<string, unknown>, k: string, label: string) => { const d = date(input, k, label); if (d > today()) throw new ValidationError('Datum framåt i tiden'); return d; };

type Stay = { id: number; cabin_id: number; guest: string; arrival: string; departure: string; rent: number; cleaning: number; deposit: number; platform: string | null; commission: number; paid_on: string; bank_account: number; settled_on: string | null; damage: number };
const ST = sql`id, cabin_id, guest, to_char(arrival,'YYYY-MM-DD') AS arrival, to_char(departure,'YYYY-MM-DD') AS departure, rent::float8 AS rent, cleaning::float8 AS cleaning, deposit::float8 AS deposit, platform,
  commission::float8 AS commission, to_char(paid_on,'YYYY-MM-DD') AS paid_on, bank_account, to_char(settled_on,'YYYY-MM-DD') AS settled_on, damage::float8 AS damage`;

export async function overview(companyId: number) {
  const t = today(), month = t.slice(0, 7);
  const [cabins, stays] = await Promise.all([
    sql<{ id: number; name: string }[]>`SELECT id, name FROM cb_cabins WHERE company_id = ${companyId} ORDER BY name`,
    sql<Stay[]>`SELECT ${ST} FROM cb_stays WHERE company_id = ${companyId} AND (settled_on IS NULL OR departure >= ${addDays(t, -60)}) ORDER BY arrival DESC, id DESC LIMIT 200`,
  ]);
  const [occ] = await Promise.all([sql<{ cabin_id: number; arrival: string; departure: string }[]>`SELECT cabin_id, to_char(arrival,'YYYY-MM-DD') AS arrival, to_char(departure,'YYYY-MM-DD') AS departure
    FROM cb_stays WHERE company_id = ${companyId} AND arrival < ${month + '-01'}::date + interval '1 month' AND departure > ${month + '-01'}::date`]);
  const name = new Map(cabins.map((c) => [c.id, c.name]));
  return {
    month,
    cabins: cabins.map((c) => { const booked = occ.filter((s) => s.cabin_id === c.id).reduce((s, x) => s + nightsInMonth(x.arrival, x.departure, month), 0); return { ...c, booked, pct: occupancy(booked, month) }; }),
    stays: stays.map((s) => ({ ...s, cabin: name.get(s.cabin_id) ?? '', nights: nights(s.arrival, s.departure), late: !s.settled_on && s.deposit > 0 && s.departure < addDays(t, -DEPOSIT_DAYS), canSettle: !s.settled_on && s.deposit > 0 && s.departure <= t })),
  };
}

export async function addCabin(actor: Actor, input: Record<string, unknown>) {
  const name = str(input, 'name', { required: true, label: 'Stuga', max: 100 });
  const r = await sql<{ id: number }[]>`INSERT INTO cb_cabins (company_id, name) VALUES (${actor.companyId}, ${name}) ON CONFLICT (company_id, name) DO NOTHING RETURNING id`;
  if (!r.length) throw new ConflictError('Stugan finns redan');
  await auditBy(sql, actor, 'create', 'cb_cabin', r[0].id, { name });
  return name;
}

/** Vistelse betald: hyra och städning med 12 % moms, deposition och eventuell plattformsprovision */
export async function bookStay(actor: Actor, input: Record<string, unknown>) {
  const cabinId = int(input, 'cabin_id', 'Stuga'); const guest = str(input, 'guest', { required: true, label: 'Gäst', max: 200 });
  const arrival = date(input, 'arrival', 'Ankomst'), departure = date(input, 'departure', 'Avresa');
  if (departure <= arrival) throw new ValidationError('Avresan ska vara efter ankomsten');
  if (nights(arrival, departure) > 90) throw new ValidationError('Korttidsuthyrning kan vara högst 90 nätter');
  const rent = amt(input, 'rent', 'hyran inklusive moms'), cleaning = amt(input, 'cleaning', 'städavgift', false), deposit = amt(input, 'deposit', 'deposition', false);
  const platform = str(input, 'platform', { max: 100 }) || null; const commission = amt(input, 'commission', 'provision', false);
  if (commission && !platform) throw new ValidationError('Ange plattformen som tar ut provisionen');
  const kind = (str(input, 'platform_kind') || 'eu') as PlatformKind; if (!(kind in PLATFORMS)) throw new ValidationError('Välj typ av plattform');
  if (commission * 1.25 >= rent + cleaning) throw new ValidationError('Provisionen är större än hyran');
  const paid = past(input, 'paid_on', 'Betaldatum'); const bank = bankOf(input);
  return sql.begin(async (tx) => {
    const [c] = await tx<{ name: string }[]>`SELECT name FROM cb_cabins WHERE id = ${cabinId} AND company_id = ${actor.companyId}`;
    if (!c) throw new NotFoundError('Stugan');
    await tx`SELECT pg_advisory_xact_lock(hashtext(${'cb_cabin:' + actor.companyId + ':' + cabinId}))`;
    const [clash] = await tx<{ guest: string }[]>`SELECT guest FROM cb_stays WHERE company_id = ${actor.companyId} AND cabin_id = ${cabinId} AND arrival < ${departure} AND departure > ${arrival} LIMIT 1`;
    if (clash) throw new ConflictError(`${c.name} är redan uthyrd till ${clash.guest} under perioden`);
    const r = stayLines({ rent, cleaning, deposit, commission, bank, platform: kind });
    const [ins] = await tx<{ id: number }[]>`INSERT INTO cb_stays (company_id, cabin_id, guest, arrival, departure, rent, cleaning, deposit, platform, commission, paid_on, bank_account)
      VALUES (${actor.companyId}, ${cabinId}, ${guest}, ${arrival}, ${departure}, ${rent}, ${cleaning}, ${deposit}, ${platform}, ${commission}, ${paid}, ${bank}) RETURNING id`;
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: paid, description: `${c.name} ${arrival}–${departure}: ${guest}${platform ? ` via ${platform}` : ''}`, lines: fromSigned(r.lines), sourceType: 'cabin_stay', sourceId: ins.id });
    await tx`UPDATE cb_stays SET voucher_id = ${v.id} WHERE id = ${ins.id}`;
    await auditBy(tx, actor, 'create', 'cb_stay', ins.id, { rent, cleaning, deposit, commission });
    return { vat: r.vat, rc: r.rc, inVat: r.inVat, payout: r.payout };
  });
}

/** Deposition återbetald efter avresan, med avdrag för skadeersättning */
export async function settleDeposit(actor: Actor, id: number, input: Record<string, unknown>) {
  const damage = amt(input, 'damage', 'skadeersättning', false); const d = past(input, 'date', 'Datum');
  return sql.begin(async (tx) => {
    const [s] = await tx<Stay[]>`SELECT ${ST} FROM cb_stays WHERE id = ${id} AND company_id = ${actor.companyId} FOR UPDATE`;
    if (!s) throw new NotFoundError('Vistelsen');
    if (s.settled_on) throw new ConflictError('Depositionen är redan reglerad');
    if (!s.deposit) throw new ValidationError('Vistelsen har ingen deposition');
    if (d < s.departure) throw new ValidationError('Depositionen regleras efter avresan');
    if (damage > s.deposit) throw new ValidationError('Skadeersättningen är större än depositionen – fakturera resten separat');
    const lines = settleLines(s.deposit, damage, s.bank_account);
    await ensure(tx, actor.companyId, lines);
    await createVoucher(tx, { actor, date: d, description: `Deposition ${s.guest}${damage ? ' med skadeersättning' : ''}`, lines: fromSigned(lines), sourceType: 'cabin_deposit', sourceId: id });
    await tx`UPDATE cb_stays SET settled_on = ${d}, damage = ${damage} WHERE id = ${id}`;
    await auditBy(tx, actor, 'settle', 'cb_stay', id, { damage });
    return { refund: s.deposit - damage, damage };
  });
}

/** Att göra: depositioner som inte har reglerats två veckor efter avresan */
export async function todoCount(companyId: number) {
  const [r] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM cb_stays WHERE company_id = ${companyId} AND settled_on IS NULL AND deposit > 0 AND departure < ${addDays(today(), -DEPOSIT_DAYS)}`;
  return r.n;
}
