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
import { ACCOUNTS, MARKETS, type Market, costLines, deliveryLines, foreignVatNo, presaleLines, saleLines, supportLines } from '@/lib/film';

const NAMES: Record<number, string> = { [ACCOUNTS.wip]: 'Pågående filmproduktioner', [ACCOUNTS.cost]: 'Produktionskostnad levererade filmer', [ACCOUNTS.support]: 'Erhållet produktionsstöd (ej levererat)',
  [ACCOUNTS.presale]: 'Förköp och förskott från tv-bolag och distributörer', [ACCOUNTS.revenue]: 'Licensintäkter film, 25 % moms', [ACCOUNTS.eu]: 'Licensintäkter film, företag i annat EU-land',
  [ACCOUNTS.world]: 'Licensintäkter film, utanför EU', [ACCOUNTS.surplus]: 'Överskjutande produktionsstöd', [ACCOUNTS.receivable]: 'Kundfordringar', [ACCOUNTS.vat25]: 'Utgående moms 25 %', [ACCOUNTS.inVat]: 'Ingående moms' };
const ensure = async (tx: Tx, companyId: number, lines: { account: number }[]) => { for (const l of lines) if (NAMES[l.account]) await tx`INSERT INTO accounts (company_id, number, name) VALUES (${companyId}, ${l.account}, ${NAMES[l.account]}) ON CONFLICT DO NOTHING`; };
const bankOf = (input: Record<string, unknown>) => { const b = int(input, 'bank_account', 'Bankkonto'); if (b < 1900 || b > 1999) throw new ValidationError('Välj ett bankkonto (19xx)'); return b; };
const amt = (input: Record<string, unknown>, k: string, label: string, required = true) => { const s = str(input, k); if (!s) { if (required) throw new ValidationError(`Ange ${label}`); return 0; } const a = parseAmount(s); if (a == null || a < 0 || (required && a === 0)) throw new ValidationError(`Ogiltigt belopp: ${label}`); return a; };
const past = (input: Record<string, unknown>, k: string, label: string) => { const d = date(input, k, label); if (d > today()) throw new ValidationError('Datum framåt i tiden'); return d; };
type Prod = { id: number; name: string; budget: number; planned_on: string | null; cost: number; support: number; presale: number; delivered_on: string | null; expense: number | null; surplus: number | null };
const PCOLS = sql`id, name, budget::float8 AS budget, to_char(planned_on,'YYYY-MM-DD') AS planned_on, cost::float8 AS cost, support::float8 AS support, presale::float8 AS presale,
  to_char(delivered_on,'YYYY-MM-DD') AS delivered_on, expense::float8 AS expense, surplus::float8 AS surplus`;
const prodFor = async (tx: Tx, companyId: number, id: number) => { const [p] = await tx<Prod[]>`SELECT ${PCOLS} FROM fp_productions WHERE id = ${id} AND company_id = ${companyId} FOR UPDATE`; if (!p) throw new NotFoundError('Produktionen finns inte'); return p; };
const open = (p: Prod) => { if (p.delivered_on) throw new ConflictError(`${p.name} är redan levererad`); };

export async function overview(companyId: number) {
  const t = today();
  const [prods, sales, financing] = await Promise.all([
    sql<Prod[]>`SELECT ${PCOLS} FROM fp_productions WHERE company_id = ${companyId} ORDER BY (delivered_on IS NULL) DESC, name LIMIT 100`,
    sql<{ id: number; production_id: number; production: string; market: Market; buyer: string; net: number; day: string }[]>`SELECT s.id, s.production_id, p.name AS production, s.market, s.buyer, s.net::float8 AS net, to_char(s.day,'YYYY-MM-DD') AS day
      FROM fp_sales s JOIN fp_productions p ON p.id = s.production_id WHERE s.company_id = ${companyId} ORDER BY s.day DESC, s.id DESC LIMIT 100`,
    sql<{ id: number; production: string; kind: string; party: string; amount: number; day: string }[]>`SELECT f.id, p.name AS production, f.kind, f.party, f.amount::float8 AS amount, to_char(f.day,'YYYY-MM-DD') AS day
      FROM fp_financing f JOIN fp_productions p ON p.id = f.production_id WHERE f.company_id = ${companyId} ORDER BY f.day DESC, f.id DESC LIMIT 40`,
  ]);
  return { sales, financing, productions: prods.map((p) => { const later = sales.filter((s) => s.production_id === p.id).reduce((s, x) => s + x.net, 0);
    return { ...p, used: p.budget ? Math.round(p.cost / p.budget * 100) : 0, later, late: !p.delivered_on && !!p.planned_on && p.planned_on < t,
      result: p.delivered_on ? p.presale + later + (p.surplus ?? 0) - (p.expense ?? 0) : null }; }) };
}

export async function start(actor: Actor, input: Record<string, unknown>) {
  const name = str(input, 'name', { required: true, label: 'Titel', max: 150 }); const budget = amt(input, 'budget', 'budgeten', false); const planned = str(input, 'planned_on') ? date(input, 'planned_on', 'Planerad leverans') : null;
  const [ins] = await sql<{ id: number }[]>`INSERT INTO fp_productions (company_id, name, budget, planned_on) VALUES (${actor.companyId}, ${name}, ${budget}, ${planned}) ON CONFLICT (company_id, name) DO NOTHING RETURNING id`;
  if (!ins) throw new ConflictError(`Det finns redan en produktion som heter ${name}`);
  await auditBy(sql, actor, 'start', 'fp_production', ins.id, { budget });
  return name;
}

export async function addCost(actor: Actor, id: number, input: Record<string, unknown>) {
  const what = str(input, 'what', { required: true, label: 'Vad', max: 200 }); const gross = amt(input, 'gross', 'beloppet inklusive moms'); const rate = int(input, 'rate', 'Momssats');
  if (![0, 6, 12, 25].includes(rate)) throw new ValidationError('Ogiltig momssats'); const d = past(input, 'day', 'Datum'); const bank = bankOf(input);
  return sql.begin(async (tx) => {
    const p = await prodFor(tx, actor.companyId, id); open(p); const r = costLines(gross, rate, bank);
    const [ins] = await tx<{ id: number }[]>`INSERT INTO fp_financing (company_id, production_id, kind, party, amount, day) VALUES (${actor.companyId}, ${id}, 'cost', ${what}, ${r.net}, ${d}) RETURNING id`;
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `${what} – ${p.name}`, lines: fromSigned(r.lines), sourceType: 'film_cost', sourceId: ins.id });
    await tx`UPDATE fp_financing SET voucher_id = ${v.id} WHERE id = ${ins.id}`;
    await tx`UPDATE fp_productions SET cost = cost + ${r.net} WHERE id = ${id}`;
    await auditBy(tx, actor, 'cost', 'fp_production', id, { net: r.net });
    return { net: r.net, over: p.budget > 0 && p.cost + r.net > p.budget };
  });
}

/** Produktionsstöd (bidrag, ingen moms) som skuld tills filmen levereras */
export async function support(actor: Actor, id: number, input: Record<string, unknown>) {
  const party = str(input, 'party', { required: true, label: 'Stödgivare', max: 200 }); const amount = amt(input, 'amount', 'stödet'); const d = past(input, 'day', 'Utbetalt'); const bank = bankOf(input);
  return sql.begin(async (tx) => {
    const p = await prodFor(tx, actor.companyId, id); open(p); const l = supportLines(amount, bank);
    const [ins] = await tx<{ id: number }[]>`INSERT INTO fp_financing (company_id, production_id, kind, party, amount, day) VALUES (${actor.companyId}, ${id}, 'support', ${party}, ${amount}, ${d}) RETURNING id`;
    await ensure(tx, actor.companyId, l);
    const v = await createVoucher(tx, { actor, date: d, description: `Produktionsstöd ${party} – ${p.name}`, lines: fromSigned(l), sourceType: 'film_support', sourceId: ins.id });
    await tx`UPDATE fp_financing SET voucher_id = ${v.id} WHERE id = ${ins.id}`;
    await tx`UPDATE fp_productions SET support = support + ${amount} WHERE id = ${id}`;
    await auditBy(tx, actor, 'support', 'fp_production', id, { amount });
    return amount;
  });
}

/** Förköp från tv-bolag eller distributör: förskott med 25 % moms vid betalningen */
export async function presale(actor: Actor, id: number, input: Record<string, unknown>) {
  const party = str(input, 'party', { required: true, label: 'Köpare', max: 200 }); const gross = amt(input, 'gross', 'beloppet inklusive moms'); const d = past(input, 'day', 'Betalt'); const bank = bankOf(input);
  return sql.begin(async (tx) => {
    const p = await prodFor(tx, actor.companyId, id); open(p); const r = presaleLines(gross, bank);
    const [ins] = await tx<{ id: number }[]>`INSERT INTO fp_financing (company_id, production_id, kind, party, amount, day) VALUES (${actor.companyId}, ${id}, 'presale', ${party}, ${r.net}, ${d}) RETURNING id`;
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `Förköp ${party} – ${p.name}`, lines: fromSigned(r.lines), sourceType: 'film_presale', sourceId: ins.id });
    await tx`UPDATE fp_financing SET voucher_id = ${v.id} WHERE id = ${ins.id}`;
    await tx`UPDATE fp_productions SET presale = presale + ${r.net} WHERE id = ${id}`;
    await auditBy(tx, actor, 'presale', 'fp_production', id, { net: r.net });
    return r.vat;
  });
}

/** Leverans: produktionen kostnadsförs med avdrag för stödet och förköpen intäktsförs */
export async function deliver(actor: Actor, id: number, input: Record<string, unknown>) {
  const d = past(input, 'date', 'Levererad');
  return sql.begin(async (tx) => {
    const p = await prodFor(tx, actor.companyId, id); open(p); if (!p.cost) throw new ConflictError('Produktionen har inga kostnader');
    const [first] = await tx<{ day: string | null }[]>`SELECT to_char(max(day),'YYYY-MM-DD') AS day FROM fp_financing WHERE production_id = ${id}`;
    if (first.day && d < first.day) throw new ValidationError(`Senaste händelsen på produktionen är ${first.day}`);
    const r = deliveryLines({ cost: p.cost, support: p.support, presale: p.presale }); await ensure(tx, actor.companyId, r.lines);
    await createVoucher(tx, { actor, date: d, description: `Leverans ${p.name}`, lines: fromSigned(r.lines), sourceType: 'film_delivery', sourceId: id });
    await tx`UPDATE fp_productions SET delivered_on = ${d}, expense = ${r.expense}, surplus = ${r.surplus} WHERE id = ${id}`;
    await auditBy(tx, actor, 'deliver', 'fp_production', id, { expense: r.expense, surplus: r.surplus, presale: p.presale });
    return p.presale + r.surplus - r.expense;
  });
}

/** Licensförsäljning efter leverans: Sverige 25 %, företag i annat EU-land (med momsnummer) och utanför EU utan moms */
export async function sale(actor: Actor, id: number, input: Record<string, unknown>) {
  const market = str(input, 'market') as Market; if (!(market in MARKETS)) throw new ValidationError('Välj marknad');
  const buyer = str(input, 'buyer', { required: true, label: 'Köpare', max: 200 }); const net = amt(input, 'net', 'beloppet exklusive moms'); const d = past(input, 'day', 'Fakturerad');
  const vatNo = market === 'eu' ? foreignVatNo(str(input, 'vat_no', { max: 20 })) : null; if (market === 'eu' && !vatNo) throw new ValidationError('Ange köparens momsregistreringsnummer i ett annat EU-land');
  return sql.begin(async (tx) => {
    const p = await prodFor(tx, actor.companyId, id); if (!p.delivered_on) throw new ConflictError(`${p.name} är inte levererad`); if (d < p.delivered_on) throw new ValidationError('Försäljning före leveransen');
    const r = saleLines(market, net);
    const [ins] = await tx<{ id: number }[]>`INSERT INTO fp_sales (company_id, production_id, market, buyer, vat_no, net, day) VALUES (${actor.companyId}, ${id}, ${market}, ${buyer}, ${vatNo}, ${net}, ${d}) RETURNING id`;
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `Licens ${p.name}: ${buyer}${vatNo ? ` (${vatNo}, omvänd skattskyldighet)` : market === 'world' ? ' (export av tjänst)' : ''}`, lines: fromSigned(r.lines), sourceType: 'film_sale', sourceId: ins.id });
    await tx`UPDATE fp_sales SET voucher_id = ${v.id} WHERE id = ${ins.id}`;
    await auditBy(tx, actor, 'sale', 'fp_sale', ins.id, { market, net });
    return r.vat;
  });
}

/** Att göra: produktioner som passerat planerad leverans utan att levereras */
export async function todoCount(companyId: number) {
  const [r] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM fp_productions WHERE company_id = ${companyId} AND delivered_on IS NULL AND planned_on < ${today()}`; return r.n;
}
