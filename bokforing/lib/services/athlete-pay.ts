import 'server-only';
import { sql } from '@/lib/db';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors';
import { auditBy } from '@/lib/server/audit';
import { createVoucher } from '@/lib/server/ledger';
import { fromSigned } from '@/lib/ledger-lines';
import { parseAmount } from '@/lib/money';
import { ACCOUNTS, KIND_LABELS, withholding, yearStatus, type Kind } from '@/lib/athlete-pay';
import { date, int, str } from './input';
import type { Actor } from './actor';

export async function overview(companyId: number, year: number) {
  const [athletes, pays, booked] = await Promise.all([
    sql<{ id: number; name: string; pnr: string; sport: string }[]>`SELECT id, name, pnr, sport FROM athletes WHERE company_id = ${companyId} ORDER BY name`,
    sql<{ id: number; athlete_id: number; paid_on: string; kind: Kind; amount: number; tax: number; note: string; voucher_id: number | null }[]>`
      SELECT id, athlete_id, to_char(paid_on,'YYYY-MM-DD') AS paid_on, kind, amount::float8 AS amount, tax::float8 AS tax, note, voucher_id
      FROM athlete_payments WHERE company_id = ${companyId} AND extract(year FROM paid_on) = ${year} ORDER BY paid_on DESC, id DESC`,
    sql<{ athlete_id: number; base: number; fee: number }[]>`SELECT athlete_id, base::float8 AS base, fee::float8 AS fee FROM athlete_fee_bookings WHERE company_id = ${companyId} AND year = ${year}`,
  ]);
  const rows = athletes.map((a) => {
    const mine = pays.filter((p) => p.athlete_id === a.id);
    const fees = mine.filter((p) => p.kind === 'fee').reduce((s, p) => s + p.amount, 0);
    const st = yearStatus(fees, year);
    const b = booked.find((x) => x.athlete_id === a.id);
    // Avgifter att boka: på hela ersättningen när gränsen är nådd, minus det som redan bokats
    const feeToBook = st.over ? st.employerFee - (b?.fee ?? 0) : 0;
    const untaxed = st.over ? mine.filter((p) => p.kind === 'fee' && !p.tax).reduce((s, p) => s + p.amount, 0) : 0;
    return { ...a, fees, expenses: mine.filter((p) => p.kind !== 'fee').reduce((s, p) => s + p.amount, 0), ...st, bookedFee: b?.fee ?? 0, feeToBook, untaxed };
  });
  return { athletes: rows, payments: pays.map((p) => ({ ...p, athlete: athletes.find((a) => a.id === p.athlete_id)?.name ?? '', label: KIND_LABELS[p.kind] })), limit: yearStatus(0, year).limit };
}

export async function addAthlete(actor: Actor, input: Record<string, unknown>) {
  const name = str(input, 'name', { required: true, label: 'Idrottsutövare', max: 200 });
  const pnr = str(input, 'pnr', { max: 13 }).replace(/\D/g, '');
  if (pnr && pnr.length !== 12) throw new ValidationError('Personnummer anges med tolv siffror');
  const [r] = await sql<{ id: number }[]>`INSERT INTO athletes (company_id, name, pnr, sport) VALUES (${actor.companyId}, ${name}, ${pnr}, ${str(input, 'sport', { max: 100 })}) RETURNING id`;
  await auditBy(sql, actor, 'create', 'athlete', r.id, { name });
}

/** Utbetalning: når årets ersättning gränsen dras 30 % skatt på utbetalningen */
export async function addPayment(actor: Actor, input: Record<string, unknown>) {
  const athleteId = int(input, 'athlete_id', 'Idrottsutövare');
  const kind = str(input, 'kind') as Kind;
  if (!['fee', 'travel', 'equipment'].includes(kind)) throw new ValidationError('Välj typ av ersättning');
  const amount = parseAmount(str(input, 'amount'));
  if (amount == null || amount <= 0) throw new ValidationError('Ange beloppet');
  const paid = date(input, 'paid_on', 'Utbetald');
  const note = str(input, 'note', { max: 200 });
  if (kind !== 'fee' && !note) throw new ValidationError('Ange vad kvittot avser');
  const bank = int(input, 'bank_account', 'Bankkonto');
  if (bank < 1900 || bank > 1999) throw new ValidationError('Välj ett bankkonto (19xx)');
  const year = Number(paid.slice(0, 4));
  return sql.begin(async (tx) => {
    const [a] = await tx<{ name: string }[]>`SELECT name FROM athletes WHERE id = ${athleteId} AND company_id = ${actor.companyId} FOR UPDATE`;
    if (!a) throw new NotFoundError('Idrottsutövaren');
    const [{ prev }] = await tx<{ prev: number }[]>`SELECT COALESCE(sum(amount), 0)::float8 AS prev FROM athlete_payments WHERE athlete_id = ${athleteId} AND kind = 'fee' AND extract(year FROM paid_on) = ${year}`;
    const tax = kind === 'fee' ? withholding(prev, amount, year) : 0;
    const account = ACCOUNTS[kind];
    const names: Record<number, string> = { 7690: 'Övriga personalkostnader (idrottsersättning)', 5800: 'Resekostnader', 5460: 'Förbrukningsmaterial', 2710: 'Personalskatt' };
    for (const n of [account, ACCOUNTS.tax]) await tx`INSERT INTO accounts (company_id, number, name) VALUES (${actor.companyId}, ${n}, ${names[n]}) ON CONFLICT DO NOTHING`;
    const [row] = await tx<{ id: number }[]>`INSERT INTO athlete_payments (company_id, athlete_id, paid_on, kind, amount, tax, note) VALUES (${actor.companyId}, ${athleteId}, ${paid}, ${kind}, ${amount}, ${tax}, ${note}) RETURNING id`;
    const v = await createVoucher(tx, { actor, date: paid, description: `${KIND_LABELS[kind]} ${a.name}${note ? `, ${note}` : ''}`,
      lines: fromSigned([{ account, amount }, { account: bank, amount: -(amount - tax) }, ...(tax ? [{ account: ACCOUNTS.tax, amount: -tax }] : [])]), sourceType: 'athlete_payment', sourceId: row.id });
    await tx`UPDATE athlete_payments SET voucher_id = ${v.id} WHERE id = ${row.id}`;
    await auditBy(tx, actor, 'create', 'athlete_payment', row.id, { kind, amount, tax });
    const st = yearStatus(prev + (kind === 'fee' ? amount : 0), year);
    return { tax, over: st.over, crossed: kind === 'fee' && st.over && prev < st.limit, left: st.left };
  });
}

/** Arbetsgivaravgifter på hela årets ersättning när gränsen är nådd (bokas en gång per utövare och år, kompletteras vid nya utbetalningar) */
export async function bookFees(actor: Actor, athleteId: number, year: number, input: Record<string, unknown>) {
  const d = date(input, 'date', 'Datum');
  return sql.begin(async (tx) => {
    const [a] = await tx<{ name: string }[]>`SELECT name FROM athletes WHERE id = ${athleteId} AND company_id = ${actor.companyId} FOR UPDATE`;
    if (!a) throw new NotFoundError('Idrottsutövaren');
    const [{ fees }] = await tx<{ fees: number }[]>`SELECT COALESCE(sum(amount), 0)::float8 AS fees FROM athlete_payments WHERE athlete_id = ${athleteId} AND kind = 'fee' AND extract(year FROM paid_on) = ${year}`;
    const st = yearStatus(fees, year);
    if (!st.over) throw new ValidationError('Årets ersättning är under gränsen – inga arbetsgivaravgifter');
    const [b] = await tx<{ fee: number }[]>`SELECT fee::float8 AS fee FROM athlete_fee_bookings WHERE company_id = ${actor.companyId} AND athlete_id = ${athleteId} AND year = ${year}`;
    const add = st.employerFee - (b?.fee ?? 0);
    if (add <= 0) throw new ConflictError('Arbetsgivaravgifterna är redan bokförda');
    for (const [n, name] of [[ACCOUNTS.feeCost, 'Arbetsgivaravgifter'], [ACCOUNTS.feeDebt, 'Avräkning lagstadgade sociala avgifter']] as const)
      await tx`INSERT INTO accounts (company_id, number, name) VALUES (${actor.companyId}, ${n}, ${name}) ON CONFLICT DO NOTHING`;
    const v = await createVoucher(tx, { actor, date: d, description: `Arbetsgivaravgifter idrottsersättning ${a.name} ${year}`, lines: fromSigned([{ account: ACCOUNTS.feeCost, amount: add }, { account: ACCOUNTS.feeDebt, amount: -add }]), sourceType: 'athlete_fees', sourceId: athleteId });
    await tx`INSERT INTO athlete_fee_bookings (company_id, athlete_id, year, base, fee, voucher_id) VALUES (${actor.companyId}, ${athleteId}, ${year}, ${fees}, ${st.employerFee}, ${v.id})
      ON CONFLICT (company_id, athlete_id, year) DO UPDATE SET base = EXCLUDED.base, fee = EXCLUDED.fee, voucher_id = EXCLUDED.voucher_id`;
    await auditBy(tx, actor, 'fees', 'athlete', athleteId, { year, add });
    return add;
  });
}

/** Att göra: utövare över gränsen där arbetsgivaravgifterna inte är bokförda fullt ut */
export async function todoCount(companyId: number) {
  const year = new Date().getFullYear();
  const o = await overview(companyId, year);
  return o.athletes.filter((a) => a.feeToBook > 0).length;
}
