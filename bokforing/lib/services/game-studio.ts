import 'server-only';
import { sql, type Tx } from '@/lib/db';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors';
import { auditBy } from '@/lib/server/audit';
import { createVoucher } from '@/lib/server/ledger';
import { fromSigned } from '@/lib/ledger-lines';
import { parseAmount } from '@/lib/money';
import { today } from '@/lib/format';
import { monthEndOf } from '@/lib/garden';
import { date, int, optInt, str } from './input';
import type { Actor } from './actor';
import { ACCOUNTS, DEFAULT_LIFE_MONTHS, UNRELEASED_WARN_MONTHS, amortLines, capitalizeLines, fundShare, monthlyAmort, monthsBetween, parseRate, payoutLines, toSek } from '@/lib/game-studio';

const NAMES: Record<number, string> = { [ACCOUNTS.asset]: 'Balanserade utgifter för spelutveckling', [ACCOUNTS.accAmort]: 'Ackumulerade avskrivningar på balanserade utgifter', [ACCOUNTS.capitalized]: 'Aktiverat arbete för egen räkning',
  [ACCOUNTS.amort]: 'Avskrivningar på balanserade utgifter', [ACCOUNTS.reserve]: 'Fond för utvecklingsutgifter', [ACCOUNTS.retained]: 'Balanserad vinst eller förlust', [ACCOUNTS.platform]: 'Försäljning via spelplattformar, utanför Sverige' };
const ensure = async (tx: Tx, companyId: number, lines: { account: number }[]) => { for (const l of lines) if (NAMES[l.account]) await tx`INSERT INTO accounts (company_id, number, name) VALUES (${companyId}, ${l.account}, ${NAMES[l.account]}) ON CONFLICT DO NOTHING`; };
const bankOf = (input: Record<string, unknown>) => { const b = int(input, 'bank_account', 'Bankkonto'); if (b < 1900 || b > 1999) throw new ValidationError('Välj ett bankkonto (19xx)'); return b; };
const amt = (input: Record<string, unknown>, k: string, label: string) => { const a = parseAmount(str(input, k)); if (a == null || a <= 0) throw new ValidationError(`Ange ${label}`); return a; };
const past = (input: Record<string, unknown>, k: string, label: string) => { const d = date(input, k, label); if (d > today()) throw new ValidationError('Datum framåt i tiden'); return d; };
const companyOf = async (db: Tx | typeof sql, id: number) => { const [c] = await db<{ company_type: string; accounting_framework: string }[]>`SELECT company_type, accounting_framework FROM companies WHERE id = ${id}`; return c; };

type Game = { id: number; title: string; life_months: number; released_on: string | null };
const G = sql`id, title, life_months, to_char(released_on,'YYYY-MM-DD') AS released_on`;

export async function overview(companyId: number) {
  const t = today();
  const [company, games, caps, amorts, payouts] = await Promise.all([
    companyOf(sql, companyId),
    sql<Game[]>`SELECT ${G} FROM gs_games WHERE company_id = ${companyId} ORDER BY (released_on IS NULL) DESC, title`,
    sql<{ game_id: number; cost: number; first: string; last: string }[]>`SELECT game_id, sum(amount)::float8 AS cost, to_char(min(day),'YYYY-MM-DD') AS first, to_char(max(day),'YYYY-MM-DD') AS last FROM gs_capitalizations WHERE company_id = ${companyId} GROUP BY game_id`,
    sql<{ game_id: number; done: number; n: number; last: string }[]>`SELECT game_id, sum(amount)::float8 AS done, count(*)::int AS n, max(month) AS last FROM gs_amortizations WHERE company_id = ${companyId} GROUP BY game_id`,
    sql<{ id: number; platform: string; day: string; currency: string; foreign_amount: number; rate: number; sek: number; title: string | null }[]>`SELECT p.id, p.platform, to_char(p.day,'YYYY-MM-DD') AS day, p.currency,
      p.foreign_amount::float8 AS foreign_amount, p.rate::float8 AS rate, p.sek::float8 AS sek, g.title FROM gs_payouts p LEFT JOIN gs_games g ON g.id = p.game_id WHERE p.company_id = ${companyId} ORDER BY p.day DESC, p.id DESC LIMIT 50`,
  ]);
  return {
    k3: company.accounting_framework === 'K3', ab: company.company_type === 'AB',
    games: games.map((g) => {
      const c = caps.find((x) => x.game_id === g.id), a = amorts.find((x) => x.game_id === g.id);
      const cost = c?.cost ?? 0, done = a?.done ?? 0;
      return { ...g, cost, done, book: cost - done, months: a?.n ?? 0, lastMonth: a?.last ?? null, first: c?.first ?? null, last: c?.last ?? null,
        stale: !g.released_on && !!c && monthsBetween(c.first, t) >= UNRELEASED_WARN_MONTHS };
    }),
    payouts, period: (() => { const y = Number(t.slice(0, 4)), m = Number(t.slice(5, 7)); return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`; })(),
  };
}

export async function addGame(actor: Actor, input: Record<string, unknown>) {
  const title = str(input, 'title', { required: true, label: 'Spelets namn', max: 200 });
  const life = optInt(input, 'life_months') ?? DEFAULT_LIFE_MONTHS;
  if (life < 1 || life > 120) throw new ValidationError('Nyttjandeperioden ska vara 1–120 månader');
  const r = await sql<{ id: number }[]>`INSERT INTO gs_games (company_id, title, life_months) VALUES (${actor.companyId}, ${title}, ${life}) ON CONFLICT (company_id, title) DO NOTHING RETURNING id`;
  if (!r.length) throw new ConflictError('Spelet finns redan');
  await auditBy(sql, actor, 'create', 'gs_game', r[0].id, { life });
  return r[0].id;
}

/** Aktivera utvecklingsutgifter – bara K3, och bara före release */
export async function capitalize(actor: Actor, id: number, input: Record<string, unknown>) {
  const amount = amt(input, 'amount', 'beloppet som aktiveras'); const description = str(input, 'description', { required: true, label: 'Beskrivning', max: 200 });
  const d = past(input, 'day', 'Datum');
  return sql.begin(async (tx) => {
    const [c] = await tx<{ company_type: string; accounting_framework: string }[]>`SELECT company_type, accounting_framework FROM companies WHERE id = ${actor.companyId} FOR UPDATE`;
    if (c.accounting_framework !== 'K3') throw new ValidationError('Egna utvecklingsutgifter får bara aktiveras av företag som tillämpar K3 – K2 förbjuder det');
    const [g] = await tx<Game[]>`SELECT ${G} FROM gs_games WHERE id = ${id} AND company_id = ${actor.companyId} FOR UPDATE`;
    if (!g) throw new NotFoundError('Spelet');
    if (g.released_on) throw new ConflictError('Spelet är redan släppt – utgifter efter release kostnadsförs');
    const ab = c.company_type === 'AB';
    const lines = capitalizeLines(amount, ab);
    const [ins] = await tx<{ id: number }[]>`INSERT INTO gs_capitalizations (company_id, game_id, day, description, amount, ab) VALUES (${actor.companyId}, ${id}, ${d}, ${description}, ${amount}, ${ab}) RETURNING id`;
    await ensure(tx, actor.companyId, lines);
    const v = await createVoucher(tx, { actor, date: d, description: `Aktiverad utveckling ${g.title}: ${description}`, lines: fromSigned(lines), sourceType: 'gs_capitalization', sourceId: ins.id });
    await tx`UPDATE gs_capitalizations SET voucher_id = ${v.id} WHERE id = ${ins.id}`;
    await auditBy(tx, actor, 'capitalize', 'gs_game', id, { amount, ab });
    return { amount, ab };
  });
}

export async function release(actor: Actor, id: number, input: Record<string, unknown>) {
  const d = past(input, 'released_on', 'Releasedatum');
  return sql.begin(async (tx) => {
    const [g] = await tx<Game[]>`SELECT ${G} FROM gs_games WHERE id = ${id} AND company_id = ${actor.companyId} FOR UPDATE`;
    if (!g) throw new NotFoundError('Spelet');
    if (g.released_on) throw new ConflictError('Spelet är redan släppt');
    const [{ last }] = await tx<{ last: string | null }[]>`SELECT to_char(max(day),'YYYY-MM-DD') AS last FROM gs_capitalizations WHERE game_id = ${id}`;
    if (last && d < last) throw new ValidationError('Releasedatum före sista aktiveringen');
    await tx`UPDATE gs_games SET released_on = ${d} WHERE id = ${id}`;
    await auditBy(tx, actor, 'release', 'gs_game', id, { released: d });
    return g.title;
  });
}

/** Månadens avskrivning för alla släppta spel; fonden för utvecklingsutgifter löses upp med samma belopp i aktiebolag */
export async function amortizeMonth(actor: Actor, input: Record<string, unknown>) {
  const month = str(input, 'month', { required: true, label: 'Månad' });
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new ValidationError('Månad måste anges som ÅÅÅÅ-MM');
  const end = monthEndOf(month);
  if (end > today()) throw new ValidationError('Månaden är inte slut än');
  return sql.begin(async (tx) => {
    await tx`SELECT pg_advisory_xact_lock(hashtext(${'gs_amort:' + actor.companyId}))`;
    const games = await tx<(Game & { cost: number; fund_cost: number; done: number; n: number; last: string | null })[]>`SELECT g.id, g.title, g.life_months, to_char(g.released_on,'YYYY-MM-DD') AS released_on,
      (SELECT coalesce(sum(amount),0)::float8 FROM gs_capitalizations WHERE game_id = g.id) AS cost,
      (SELECT coalesce(sum(amount),0)::float8 FROM gs_amortizations WHERE game_id = g.id) AS done,
      (SELECT count(*)::int FROM gs_amortizations WHERE game_id = g.id) AS n,
      (SELECT max(month) FROM gs_amortizations WHERE game_id = g.id) AS last,
      (SELECT coalesce(sum(amount) FILTER (WHERE ab),0)::float8 FROM gs_capitalizations WHERE game_id = g.id) AS fund_cost
      FROM gs_games g WHERE g.company_id = ${actor.companyId} AND g.released_on IS NOT NULL AND to_char(g.released_on,'YYYY-MM') <= ${month} FOR UPDATE`;
    let sum = 0, count = 0;
    for (const g of games) {
      if (g.last && g.last >= month) continue;
      const amount = monthlyAmort(g.cost, g.life_months, g.done, g.n);
      if (amount <= 0) continue;
      const fund = fundShare(amount, g.cost, g.fund_cost);
      const [ins] = await tx<{ id: number }[]>`INSERT INTO gs_amortizations (company_id, game_id, month, amount, ab) VALUES (${actor.companyId}, ${g.id}, ${month}, ${amount}, ${fund > 0}) RETURNING id`;
      const lines = amortLines(amount, fund);
      await ensure(tx, actor.companyId, lines);
      const v = await createVoucher(tx, { actor, date: end, description: `Avskrivning ${g.title} ${month}`, lines: fromSigned(lines), sourceType: 'gs_amortization', sourceId: ins.id });
      await tx`UPDATE gs_amortizations SET voucher_id = ${v.id} WHERE id = ${ins.id}`;
      sum += amount; count++;
    }
    if (!count) throw new ConflictError('Inget att skriva av för månaden');
    await auditBy(tx, actor, 'amortize', 'gs_month', null, { month, sum, count });
    return { sum, count };
  });
}

export async function addPayout(actor: Actor, input: Record<string, unknown>) {
  const platform = str(input, 'platform', { required: true, label: 'Plattform', max: 100 });
  const currency = str(input, 'currency', { required: true, label: 'Valuta', max: 3 }).toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) throw new ValidationError('Ange valutakod med tre bokstäver (t.ex. USD)');
  const foreign = amt(input, 'foreign_amount', 'utbetalt belopp i valutan');
  const rate = currency === 'SEK' ? 1 : parseRate(str(input, 'rate'));
  if (rate == null) throw new ValidationError('Ange växelkursen vid utbetalningen (kronor per valutaenhet)');
  const d = past(input, 'day', 'Utbetalningsdag'); const bank = bankOf(input); const gameId = optInt(input, 'game_id');
  return sql.begin(async (tx) => {
    if (gameId != null) { const [g] = await tx`SELECT 1 FROM gs_games WHERE id = ${gameId} AND company_id = ${actor.companyId}`; if (!g) throw new NotFoundError('Spelet'); }
    const sek = toSek(foreign, rate);
    const [ins] = await tx<{ id: number }[]>`INSERT INTO gs_payouts (company_id, game_id, platform, day, currency, foreign_amount, rate, sek) VALUES (${actor.companyId}, ${gameId}, ${platform}, ${d}, ${currency}, ${foreign}, ${rate}, ${sek}) RETURNING id`;
    const lines = payoutLines(sek, bank);
    await ensure(tx, actor.companyId, lines);
    const v = await createVoucher(tx, { actor, date: d, description: `Utbetalning ${platform} ${currency}`, lines: fromSigned(lines), sourceType: 'gs_payout', sourceId: ins.id });
    await tx`UPDATE gs_payouts SET voucher_id = ${v.id} WHERE id = ${ins.id}`;
    await auditBy(tx, actor, 'payout', 'gs_payout', ins.id, { currency, foreign, rate, sek });
    return sek;
  });
}

/** Att göra: spel som inte släppts 24 månader efter första aktiveringen (nedskrivningsprövning) */
export async function todoCount(companyId: number) {
  const t = today(), y = Number(t.slice(0, 4)) - 2, cutoff = `${y}${t.slice(4) === '-02-29' ? '-02-28' : t.slice(4)}`;
  const [r] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM gs_games g WHERE company_id = ${companyId} AND released_on IS NULL
    AND (SELECT min(day) FROM gs_capitalizations WHERE game_id = g.id) <= ${cutoff}::date`;
  return r.n;
}
