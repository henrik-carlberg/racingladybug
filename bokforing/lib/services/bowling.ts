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
import { ACCOUNTS, earnedThrough, laneGross, leagueLines, partySplit, prevMonth, recognizeLines, visitLines } from '@/lib/bowling';

const NAMES: Record<number, string> = { [ACCOUNTS.lanes]: 'Banhyra bowling, 6 % moms', [ACCOUNTS.food]: 'Mat och dryck, 12 % moms', [ACCOUNTS.shop]: 'Skohyra och varor, 25 % moms', [ACCOUNTS.league]: 'Seriespel, 6 % moms',
  [ACCOUNTS.deferred]: 'Förutbetalda seriespelsavgifter', [ACCOUNTS.vat6]: 'Utgående moms 6 %', [ACCOUNTS.vat12]: 'Utgående moms 12 %', [ACCOUNTS.vat25]: 'Utgående moms 25 %', [ACCOUNTS.receivable]: 'Kundfordringar' };
const ensure = async (tx: Tx, companyId: number, lines: { account: number }[]) => { for (const l of lines) if (NAMES[l.account]) await tx`INSERT INTO accounts (company_id, number, name) VALUES (${companyId}, ${l.account}, ${NAMES[l.account]}) ON CONFLICT DO NOTHING`; };
const bankOf = (input: Record<string, unknown>) => { const b = int(input, 'bank_account', 'Bankkonto'); if (b < 1900 || b > 1999) throw new ValidationError('Välj ett bankkonto (19xx)'); return b; };
const amt = (input: Record<string, unknown>, k: string, label: string, required = true) => { const s = str(input, k); if (!s) { if (required) throw new ValidationError(`Ange ${label}`); return 0; } const a = parseAmount(s); if (a == null || a < 0 || (required && a === 0)) throw new ValidationError(`Ogiltigt belopp: ${label}`); return a; };
const past = (input: Record<string, unknown>, k: string, label: string) => { const d = date(input, k, label); if (d > today()) throw new ValidationError('Datum framåt i tiden'); return d; };
const num = (input: Record<string, unknown>, k: string, label: string, max: number) => { const v = Number(str(input, k).replace(/\s/g, '').replace(',', '.')); if (!Number.isFinite(v) || v <= 0 || v > max) throw new ValidationError(`Ange ${label}`); return v; };
const ym = (d: string) => d.slice(0, 7);
type League = { id: number; name: string; starts_on: string; ends_on: string; fee: number; teams: number; net: number; recognized: number; through: string | null };

export async function overview(companyId: number) {
  const t = today(), last = prevMonth(t);
  const [visits, leagues] = await Promise.all([
    sql<{ id: number; kind: 'lanes' | 'party'; customer: string; day: string; lanes: number; food: number; shop: number }[]>`SELECT id, kind, customer, to_char(day,'YYYY-MM-DD') AS day, lanes::float8 AS lanes, food::float8 AS food, shop::float8 AS shop
      FROM bw_visits WHERE company_id = ${companyId} ORDER BY day DESC, id DESC LIMIT 50`,
    sql<League[]>`SELECT id, name, to_char(starts_on,'YYYY-MM-DD') AS starts_on, to_char(ends_on,'YYYY-MM-DD') AS ends_on, fee::float8 AS fee, teams, net::float8 AS net, recognized::float8 AS recognized, through
      FROM bw_leagues WHERE company_id = ${companyId} ORDER BY (recognized < net) DESC, starts_on DESC LIMIT 100`,
  ]);
  return { last, visits, leagues: leagues.map((l) => ({ ...l, pending: Math.max(0, earnedThrough(l.net, l.starts_on, l.ends_on, last) - l.recognized) })) };
}

async function book(actor: Actor, kind: 'lanes' | 'party', customer: string, d: string, parts: { lanes: number; food: number; shop: number }, bank: number, what: string) {
  return sql.begin(async (tx) => {
    const r = visitLines({ ...parts, bank });
    const [ins] = await tx<{ id: number }[]>`INSERT INTO bw_visits (company_id, kind, customer, day, lanes, food, shop) VALUES (${actor.companyId}, ${kind}, ${customer}, ${d}, ${parts.lanes}, ${parts.food}, ${parts.shop}) RETURNING id`;
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `${what}: ${customer}`, lines: fromSigned(r.lines), sourceType: 'bowling_visit', sourceId: ins.id });
    await tx`UPDATE bw_visits SET voucher_id = ${v.id} WHERE id = ${ins.id}`;
    await auditBy(tx, actor, kind, 'bw_visit', ins.id, parts);
    return r.vat;
  });
}

/** Banbokning: banhyra 6 %, mat och dryck 12 %, skohyra och varor 25 % */
export async function visit(actor: Actor, input: Record<string, unknown>) {
  const customer = str(input, 'customer', { required: true, label: 'Kund', max: 200 }); const lanes = int(input, 'lanes', 'Banor'); if (lanes < 1 || lanes > 100) throw new ValidationError('Ange antal banor');
  const hours = num(input, 'hours', 'timmar', 24); const rate = amt(input, 'rate', 'pris per bantimme'); const food = amt(input, 'food', 'mat och dryck', false); const shop = amt(input, 'shop', 'skohyra och varor', false);
  const d = past(input, 'day', 'Datum'); const bank = bankOf(input);
  return book(actor, 'lanes', customer, d, { lanes: laneGross(lanes, hours, rate), food, shop }, bank, `Bowling ${lanes} ${lanes === 1 ? 'bana' : 'banor'} ${String(hours).replace('.', ',')} h`);
}

/** Kalaspaket: pris per barn fördelat på bowling, mat och kalaspåse efter listpriserna */
export async function party(actor: Actor, input: Record<string, unknown>) {
  const customer = str(input, 'customer', { required: true, label: 'Kund', max: 200 }); const kids = int(input, 'kids', 'Antal barn'); if (kids < 1 || kids > 200) throw new ValidationError('Ange antal barn');
  const price = amt(input, 'price', 'pris per barn'); const lanesList = amt(input, 'list_lanes', 'listpris bowling', false), foodList = amt(input, 'list_food', 'listpris mat', false), bagList = amt(input, 'list_bag', 'listpris kalaspåse', false);
  if (lanesList + foodList + bagList === 0) throw new ValidationError('Ange listpriserna för bowling, mat och kalaspåse så att paketet kan delas på rätt momssatser');
  const d = past(input, 'day', 'Datum'); const bank = bankOf(input);
  return book(actor, 'party', customer, d, partySplit(price * kids, lanesList, foodList, bagList), bank, `Kalaspaket ${kids} barn`);
}

/** Seriespel: lagavgift för säsongen faktureras i förskott */
export async function league(actor: Actor, input: Record<string, unknown>) {
  const name = str(input, 'name', { required: true, label: 'Serie', max: 100 }); const starts = date(input, 'starts_on', 'Säsongsstart'); const ends = date(input, 'ends_on', 'Säsongsslut');
  if (ends < starts) throw new ValidationError('Säsongen slutar före start'); const fee = amt(input, 'fee', 'avgiften per lag'); const teams = int(input, 'teams', 'Antal lag'); if (teams < 1 || teams > 500) throw new ValidationError('Ange antal lag');
  const d = past(input, 'invoiced_on', 'Fakturadatum');
  return sql.begin(async (tx) => {
    const r = leagueLines(fee, teams);
    const [ins] = await tx<{ id: number }[]>`INSERT INTO bw_leagues (company_id, name, starts_on, ends_on, fee, teams, net) VALUES (${actor.companyId}, ${name}, ${starts}, ${ends}, ${fee}, ${teams}, ${r.net}) ON CONFLICT (company_id, name) DO NOTHING RETURNING id`;
    if (!ins) throw new ConflictError(`Det finns redan en serie som heter ${name}`);
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `Seriespel ${name}: ${teams} lag`, lines: fromSigned(r.lines), sourceType: 'bowling_league', sourceId: ins.id });
    await tx`UPDATE bw_leagues SET voucher_id = ${v.id} WHERE id = ${ins.id}`;
    await auditBy(tx, actor, 'league', 'bw_league', ins.id, { fee, teams });
    return r.gross;
  });
}

/** Intäktsför seriespelen jämnt per månad t.o.m. en avslutad månad */
export async function recognize(actor: Actor, input: Record<string, unknown>) {
  const month = str(input, 'month', { required: true, label: 'Månad', max: 7 }); if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new ValidationError('Ange månaden som ÅÅÅÅ-MM');
  if (month >= ym(today())) throw new ValidationError('Månaden är inte avslutad');
  return sql.begin(async (tx) => {
    const ls = await tx<League[]>`SELECT id, name, to_char(starts_on,'YYYY-MM-DD') AS starts_on, to_char(ends_on,'YYYY-MM-DD') AS ends_on, net::float8 AS net, recognized::float8 AS recognized, through
      FROM bw_leagues WHERE company_id = ${actor.companyId} AND recognized < net ORDER BY id FOR UPDATE`;
    let total = 0;
    for (const l of ls) {
      const amount = earnedThrough(l.net, l.starts_on, l.ends_on, month) - l.recognized; if (amount <= 0) continue;
      const lines = recognizeLines(amount); await ensure(tx, actor.companyId, lines);
      await createVoucher(tx, { actor, date: monthEndOf(month), description: `Seriespel ${l.name} intäktsfört t.o.m. ${month}`, lines: fromSigned(lines), sourceType: 'bowling_recognition', sourceId: l.id });
      await tx`UPDATE bw_leagues SET recognized = recognized + ${amount}, through = ${month} WHERE id = ${l.id}`;
      total += amount;
    }
    if (!total) throw new ConflictError(`Inget att intäktsföra t.o.m. ${month}`);
    await auditBy(tx, actor, 'recognize', 'bw_league', null, { month, total });
    return total;
  });
}

/** Att göra: seriespel med intjänad avgift t.o.m. förra månaden som inte intäktsförts */
export async function todoCount(companyId: number) {
  const last = prevMonth(today());
  const ls = await sql<{ net: number; recognized: number; starts_on: string; ends_on: string }[]>`SELECT net::float8 AS net, recognized::float8 AS recognized, to_char(starts_on,'YYYY-MM-DD') AS starts_on, to_char(ends_on,'YYYY-MM-DD') AS ends_on
    FROM bw_leagues WHERE company_id = ${companyId} AND recognized < net`;
  return ls.filter((l) => earnedThrough(l.net, l.starts_on, l.ends_on, last) > l.recognized).length;
}
