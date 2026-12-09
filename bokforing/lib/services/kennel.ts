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
import { ACCOUNTS, cogsOf, costLines, depLines, depositLines, depreciatedThrough, prevMonth, refundLines, retireLines, saleLines } from '@/lib/kennel';

const NAMES: Record<number, string> = { [ACCOUNTS.puppies]: 'Valpförsäljning, 25 % moms', [ACCOUNTS.wip]: 'Kullar under uppfödning', [ACCOUNTS.cogs]: 'Uppfödningskostnad sålda valpar',
  [ACCOUNTS.deposit]: 'Handpenningar för valpar', [ACCOUNTS.dogs]: 'Avelsdjur', [ACCOUNTS.depreciation]: 'Avskrivningar inventarier', [ACCOUNTS.gain]: 'Vinst vid avyttring av inventarier',
  [ACCOUNTS.loss]: 'Förlust vid avyttring av inventarier', [ACCOUNTS.vat25]: 'Utgående moms 25 %', [ACCOUNTS.inVat]: 'Ingående moms' };
const ensure = async (tx: Tx, companyId: number, lines: { account: number }[]) => { for (const l of lines) if (NAMES[l.account]) await tx`INSERT INTO accounts (company_id, number, name) VALUES (${companyId}, ${l.account}, ${NAMES[l.account]}) ON CONFLICT DO NOTHING`; };
const bankOf = (input: Record<string, unknown>) => { const b = int(input, 'bank_account', 'Bankkonto'); if (b < 1900 || b > 1999) throw new ValidationError('Välj ett bankkonto (19xx)'); return b; };
const amt = (input: Record<string, unknown>, k: string, label: string, required = true) => { const s = str(input, k); if (!s) { if (required) throw new ValidationError(`Ange ${label}`); return 0; } const a = parseAmount(s); if (a == null || a < 0 || (required && a === 0)) throw new ValidationError(`Ogiltigt belopp: ${label}`); return a; };
const past = (input: Record<string, unknown>, k: string, label: string) => { const d = date(input, k, label); if (d > today()) throw new ValidationError('Datum framåt i tiden'); return d; };
const ym = (d: string) => d.slice(0, 7);
const monthOf = (input: Record<string, unknown>) => { const m = str(input, 'month', { required: true, label: 'Månad', max: 7 }); if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(m)) throw new ValidationError('Ange månaden som ÅÅÅÅ-MM'); return m; };
const rateOf = (input: Record<string, unknown>, allowed = [0, 6, 12, 25]) => { const r = int(input, 'rate', 'Momssats'); if (!allowed.includes(r)) throw new ValidationError('Ogiltig momssats'); return r; };
type Dog = { id: number; name: string; acquired_on: string; cost: number; depreciated: number; retired_on: string | null };
const DCOLS = sql`id, name, to_char(acquired_on,'YYYY-MM-DD') AS acquired_on, cost::float8 AS cost, depreciated::float8 AS depreciated, to_char(retired_on,'YYYY-MM-DD') AS retired_on`;
type Litter = { id: number; name: string; mother: string; born_on: string; puppies: number; cost: number; sold: number; cogs: number; revenue: number };
const LCOLS = sql`id, name, mother, to_char(born_on,'YYYY-MM-DD') AS born_on, puppies, cost::float8 AS cost, sold, cogs::float8 AS cogs, revenue::float8 AS revenue`;
const litterFor = async (tx: Tx, companyId: number, id: number) => { const [l] = await tx<Litter[]>`SELECT ${LCOLS} FROM kn_litters WHERE id = ${id} AND company_id = ${companyId} FOR UPDATE`; if (!l) throw new NotFoundError('Kullen finns inte'); return l; };
const openDeposits = async (tx: Tx, litterId: number) => (await tx<{ n: number }[]>`SELECT count(*)::int AS n FROM kn_deposits WHERE litter_id = ${litterId} AND status = 'open'`)[0].n;

export async function overview(companyId: number) {
  const last = prevMonth(today());
  const [dogs, litters, deposits] = await Promise.all([
    sql<Dog[]>`SELECT ${DCOLS} FROM kn_dogs WHERE company_id = ${companyId} ORDER BY (retired_on IS NULL) DESC, name`,
    sql<Litter[]>`SELECT ${LCOLS} FROM kn_litters WHERE company_id = ${companyId} ORDER BY born_on DESC LIMIT 50`,
    sql<{ id: number; litter_id: number; litter: string; buyer: string; gross: number; day: string }[]>`SELECT d.id, d.litter_id, l.name AS litter, d.buyer, d.gross::float8 AS gross, to_char(d.day,'YYYY-MM-DD') AS day
      FROM kn_deposits d JOIN kn_litters l ON l.id = d.litter_id WHERE d.company_id = ${companyId} AND d.status = 'open' ORDER BY d.day`,
  ]);
  return { last, deposits,
    dogs: dogs.map((d) => ({ ...d, book: d.cost - d.depreciated, pending: d.retired_on ? 0 : Math.max(0, depreciatedThrough(d.cost, d.acquired_on, last) - d.depreciated) })),
    litters: litters.map((l) => ({ ...l, left: l.puppies - l.sold - deposits.filter((d) => d.litter_id === l.id).length, result: l.revenue - l.cogs, perPuppy: Math.round(l.cost / l.puppies) })) };
}

export async function addDog(actor: Actor, input: Record<string, unknown>) {
  const name = str(input, 'name', { required: true, label: 'Namn', max: 100 }); const gross = amt(input, 'gross', 'priset'); const rate = rateOf(input, [0, 25]); const d = past(input, 'acquired_on', 'Köpt'); const bank = bankOf(input);
  return sql.begin(async (tx) => {
    const r = costLines(gross, rate, bank, ACCOUNTS.dogs);
    const [ins] = await tx<{ id: number }[]>`INSERT INTO kn_dogs (company_id, name, acquired_on, cost) VALUES (${actor.companyId}, ${name}, ${d}, ${r.net}) ON CONFLICT (company_id, name) DO NOTHING RETURNING id`;
    if (!ins) throw new ConflictError(`Det finns redan ett avelsdjur som heter ${name}`);
    await ensure(tx, actor.companyId, r.lines);
    await createVoucher(tx, { actor, date: d, description: `Köp av avelsdjur ${name}`, lines: fromSigned(r.lines), sourceType: 'kennel_dog', sourceId: ins.id });
    await auditBy(tx, actor, 'add_dog', 'kn_dog', ins.id, { net: r.net });
    return r.net;
  });
}

/** Avskrivning av avelsdjuren t.o.m. en avslutad månad */
export async function depreciate(actor: Actor, input: Record<string, unknown>) {
  const month = monthOf(input); if (month >= ym(today())) throw new ValidationError('Månaden är inte avslutad');
  return sql.begin(async (tx) => {
    const dogs = await tx<Dog[]>`SELECT ${DCOLS} FROM kn_dogs WHERE company_id = ${actor.companyId} AND retired_on IS NULL AND depreciated < cost ORDER BY id FOR UPDATE`;
    let total = 0;
    for (const d of dogs) {
      const amount = depreciatedThrough(d.cost, d.acquired_on, month) - d.depreciated; if (amount <= 0) continue;
      const l = depLines(amount); await ensure(tx, actor.companyId, l);
      await createVoucher(tx, { actor, date: monthEndOf(month), description: `Avskrivning avelsdjur ${d.name} t.o.m. ${month}`, lines: fromSigned(l), sourceType: 'kennel_depreciation', sourceId: d.id });
      await tx`UPDATE kn_dogs SET depreciated = depreciated + ${amount} WHERE id = ${d.id}`; total += amount;
    }
    if (!total) throw new ConflictError(`Inget att skriva av t.o.m. ${month}`);
    await auditBy(tx, actor, 'depreciate', 'kn_dog', null, { month, total });
    return total;
  });
}

/** Avelsdjur säljs eller utrangeras: bokfört värde ut, vinst eller förlust */
export async function retire(actor: Actor, id: number, input: Record<string, unknown>) {
  const price = amt(input, 'price', 'priset inklusive moms', false); const d = past(input, 'date', 'Datum'); const bank = bankOf(input);
  return sql.begin(async (tx) => {
    const [g] = await tx<Dog[]>`SELECT ${DCOLS} FROM kn_dogs WHERE id = ${id} AND company_id = ${actor.companyId} FOR UPDATE`;
    if (!g) throw new NotFoundError('Avelsdjuret finns inte'); if (g.retired_on) throw new ConflictError(`${g.name} är redan avyttrad`); if (d < g.acquired_on) throw new ValidationError('Datum före köpet');
    if (g.depreciated > depreciatedThrough(g.cost, g.acquired_on, d.slice(0, 7))) throw new ValidationError(`Avskrivning är bokförd efter ${d} – välj ett senare datum`);
    const r = retireLines(g.cost - g.depreciated, price, bank); await ensure(tx, actor.companyId, r.lines);
    await createVoucher(tx, { actor, date: d, description: `${price ? 'Försäljning' : 'Utrangering'} av avelsdjur ${g.name}`, lines: fromSigned(r.lines), sourceType: 'kennel_retire', sourceId: id });
    await tx`UPDATE kn_dogs SET retired_on = ${d} WHERE id = ${id}`;
    await auditBy(tx, actor, 'retire', 'kn_dog', id, { price, diff: r.diff });
    return r.diff;
  });
}

export async function litter(actor: Actor, input: Record<string, unknown>) {
  const name = str(input, 'name', { required: true, label: 'Kull', max: 100 }); const mother = str(input, 'mother', { label: 'Tik', max: 100 }); const d = past(input, 'born_on', 'Född');
  const puppies = int(input, 'puppies', 'Valpar'); if (puppies < 1 || puppies > 20) throw new ValidationError('Ange antal valpar (1–20)');
  const [ins] = await sql<{ id: number }[]>`INSERT INTO kn_litters (company_id, name, mother, born_on, puppies) VALUES (${actor.companyId}, ${name}, ${mother}, ${d}, ${puppies}) ON CONFLICT (company_id, name) DO NOTHING RETURNING id`;
  if (!ins) throw new ConflictError(`Det finns redan en kull som heter ${name}`);
  await auditBy(sql, actor, 'litter', 'kn_litter', ins.id, { puppies });
  return name;
}

export async function addCost(actor: Actor, id: number, input: Record<string, unknown>) {
  const what = str(input, 'what', { required: true, label: 'Vad', max: 200 }); const gross = amt(input, 'gross', 'beloppet inklusive moms'); const rate = rateOf(input); const d = past(input, 'day', 'Datum'); const bank = bankOf(input);
  return sql.begin(async (tx) => {
    const l = await litterFor(tx, actor.companyId, id); if (l.sold >= l.puppies) throw new ConflictError(`Alla valpar i ${l.name} är sålda`);
    const r = costLines(gross, rate, bank); await ensure(tx, actor.companyId, r.lines);
    await createVoucher(tx, { actor, date: d, description: `${what} – ${l.name}`, lines: fromSigned(r.lines), sourceType: 'kennel_cost', sourceId: id });
    await tx`UPDATE kn_litters SET cost = cost + ${r.net} WHERE id = ${id}`;
    await auditBy(tx, actor, 'cost', 'kn_litter', id, { net: r.net });
    return r.net;
  });
}

/** Handpenning vid reservation: förskott med 25 % moms */
export async function deposit(actor: Actor, id: number, input: Record<string, unknown>) {
  const buyer = str(input, 'buyer', { required: true, label: 'Köpare', max: 200 }); const gross = amt(input, 'gross', 'handpenningen'); const d = past(input, 'day', 'Betald'); const bank = bankOf(input);
  return sql.begin(async (tx) => {
    const l = await litterFor(tx, actor.companyId, id); if (l.sold + await openDeposits(tx, id) >= l.puppies) throw new ConflictError(`Alla valpar i ${l.name} är sålda eller reserverade`);
    const r = depositLines(gross, bank);
    const [ins] = await tx<{ id: number }[]>`INSERT INTO kn_deposits (company_id, litter_id, buyer, gross, net, day) VALUES (${actor.companyId}, ${id}, ${buyer}, ${gross}, ${r.net}, ${d}) RETURNING id`;
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `Handpenning valp ${l.name}: ${buyer}`, lines: fromSigned(r.lines), sourceType: 'kennel_deposit', sourceId: ins.id });
    await tx`UPDATE kn_deposits SET voucher_id = ${v.id} WHERE id = ${ins.id}`;
    await auditBy(tx, actor, 'deposit', 'kn_deposit', ins.id, { gross });
    return r.vat;
  });
}

export async function refund(actor: Actor, id: number, input: Record<string, unknown>) {
  const d = past(input, 'date', 'Återbetald'); const bank = bankOf(input);
  return sql.begin(async (tx) => {
    const [x] = await tx<{ buyer: string; gross: number; net: number; status: string; day: string }[]>`SELECT buyer, gross::float8 AS gross, net::float8 AS net, status, to_char(day,'YYYY-MM-DD') AS day FROM kn_deposits
      WHERE id = ${id} AND company_id = ${actor.companyId} FOR UPDATE`;
    if (!x) throw new NotFoundError('Handpenningen finns inte'); if (x.status !== 'open') throw new ConflictError('Handpenningen är redan avräknad eller återbetald'); if (d < x.day) throw new ValidationError('Återbetalning före betalningen');
    const l = refundLines(x.gross, x.net, bank); await ensure(tx, actor.companyId, l);
    await createVoucher(tx, { actor, date: d, description: `Återbetald handpenning: ${x.buyer}`, lines: fromSigned(l), sourceType: 'kennel_refund', sourceId: id });
    await tx`UPDATE kn_deposits SET status = 'refunded' WHERE id = ${id}`;
    await auditBy(tx, actor, 'refund', 'kn_deposit', id, { gross: x.gross });
    return x.gross;
  });
}

/** Valpförsäljning med avräkning av handpenning; kullens kostnad fördelas jämnt per valp */
export async function sell(actor: Actor, id: number, input: Record<string, unknown>) {
  const price = amt(input, 'price', 'priset inklusive moms'); const d = past(input, 'day', 'Såld'); const bank = bankOf(input);
  const depositId = str(input, 'deposit_id') ? int(input, 'deposit_id', 'Handpenning') : null;
  return sql.begin(async (tx) => {
    const l = await litterFor(tx, actor.companyId, id); if (l.sold >= l.puppies) throw new ConflictError(`Alla valpar i ${l.name} är sålda`); if (d < l.born_on) throw new ValidationError('Försäljning före födseln');
    let dep: { id: number; buyer: string; gross: number; net: number } | undefined;
    if (depositId) { [dep] = await tx<{ id: number; buyer: string; gross: number; net: number }[]>`SELECT id, buyer, gross::float8 AS gross, net::float8 AS net FROM kn_deposits
      WHERE id = ${depositId} AND litter_id = ${id} AND company_id = ${actor.companyId} AND status = 'open' FOR UPDATE`; if (!dep) throw new NotFoundError('Handpenningen finns inte eller är redan avräknad'); }
    else if (l.sold + await openDeposits(tx, id) >= l.puppies) throw new ConflictError(`Återstående valpar i ${l.name} är reserverade – välj handpenningen`);
    const buyer = dep?.buyer ?? str(input, 'buyer', { required: true, label: 'Köpare', max: 200 });
    if (dep && price < dep.gross) throw new ValidationError('Priset är lägre än handpenningen');
    const cogs = cogsOf(l.cost, l.puppies, l.sold, l.cogs); const r = saleLines({ price, depositGross: dep?.gross ?? 0, depositNet: dep?.net ?? 0, cogs, bank });
    const [ins] = await tx<{ id: number }[]>`INSERT INTO kn_sales (company_id, litter_id, buyer, price, deposit_id, cogs, day) VALUES (${actor.companyId}, ${id}, ${buyer}, ${price}, ${dep?.id ?? null}, ${cogs}, ${d}) RETURNING id`;
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `Valp ur ${l.name}: ${buyer}`, lines: fromSigned(r.lines), sourceType: 'kennel_sale', sourceId: ins.id });
    await tx`UPDATE kn_sales SET voucher_id = ${v.id} WHERE id = ${ins.id}`;
    if (dep) await tx`UPDATE kn_deposits SET status = 'used' WHERE id = ${dep.id}`;
    await tx`UPDATE kn_litters SET sold = sold + 1, cogs = cogs + ${cogs}, revenue = revenue + ${r.net} WHERE id = ${id}`;
    await auditBy(tx, actor, 'sell', 'kn_sale', ins.id, { price, cogs });
    return { vat: r.vat, cogs };
  });
}

/** Att göra: avelsdjur med avskrivning t.o.m. förra månaden som inte bokförts */
export async function todoCount(companyId: number) { return (await overview(companyId)).dogs.filter((d) => d.pending > 0).length; }
