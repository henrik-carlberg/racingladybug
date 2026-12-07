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
import { ACCOUNTS, MEMBER_LATE_DAYS, SEASON, dayLines, membershipLines, paidLines, recognizeLines, seasonAmount } from '@/lib/golf';

const NAMES: Record<number, string> = { [ACCOUNTS.membership]: 'Årsavgifter golf, 6 % moms', [ACCOUNTS.greenfee]: 'Greenfee, 6 % moms', [ACCOUNTS.shop]: 'Golfshop, 25 % moms', [ACCOUNTS.carts]: 'Uthyrning golfbilar, 25 % moms',
  [ACCOUNTS.range]: 'Rangebollar, 6 % moms', [ACCOUNTS.deferred]: 'Förutbetalda årsavgifter', [ACCOUNTS.vat6]: 'Utgående moms 6 %', [ACCOUNTS.vat25]: 'Utgående moms 25 %', [ACCOUNTS.receivable]: 'Kundfordringar' };
const ensure = async (tx: Tx, companyId: number, lines: { account: number }[]) => { for (const l of lines) if (NAMES[l.account]) await tx`INSERT INTO accounts (company_id, number, name) VALUES (${companyId}, ${l.account}, ${NAMES[l.account]}) ON CONFLICT DO NOTHING`; };
const bankOf = (input: Record<string, unknown>) => { const b = int(input, 'bank_account', 'Bankkonto'); if (b < 1900 || b > 1999) throw new ValidationError('Välj ett bankkonto (19xx)'); return b; };
const amt = (input: Record<string, unknown>, k: string, label: string, required = true) => { const s = str(input, k); if (!s) { if (required) throw new ValidationError(`Ange ${label}`); return 0; } const a = parseAmount(s); if (a == null || a < 0 || (required && a === 0)) throw new ValidationError(`Ogiltigt belopp: ${label}`); return a; };
const past = (input: Record<string, unknown>, k: string, label: string) => { const d = date(input, k, label); if (d > today()) throw new ValidationError('Datum framåt i tiden'); return d; };

type Member = { id: number; member: string; year: number; gross: number; net: number; invoiced_on: string; paid_on: string | null };
const MEM = sql`id, member, year, gross::float8 AS gross, net::float8 AS net, to_char(invoiced_on,'YYYY-MM-DD') AS invoiced_on, to_char(paid_on,'YYYY-MM-DD') AS paid_on`;
type Day = { id: number; day: string; greenfee: number; range: number; shop: number; carts: number };
const monthEnd = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);

/** Säsongsläget för ett år: förskott, intäktsfört och nästa månad att intäktsföra */
async function season(db: Tx | typeof sql, companyId: number, year: number) {
  const [r] = await db<{ net: number; done: number }[]>`SELECT
    (SELECT coalesce(sum(net),0)::float8 FROM golf_memberships WHERE company_id = ${companyId} AND year = ${year}) AS net,
    (SELECT coalesce(sum(amount),0)::float8 FROM golf_season_recognitions WHERE company_id = ${companyId} AND year = ${year}) AS done`;
  const months = (await db<{ month: number }[]>`SELECT month FROM golf_season_recognitions WHERE company_id = ${companyId} AND year = ${year}`).map((x) => x.month);
  const left = SEASON.filter((m) => !months.includes(m));
  const next = left[0] ?? null;
  return { year, net: r.net, done: r.done, remaining: r.net - r.done, next, nextEnd: next ? monthEnd(year, next) : null, amount: next ? seasonAmount(r.net - r.done, left.length) : 0 };
}

export async function overview(companyId: number) {
  const t = today(), year = Number(t.slice(0, 4)), late = addDays(t, -MEMBER_LATE_DAYS);
  const [members, days] = await Promise.all([
    sql<Member[]>`SELECT ${MEM} FROM golf_memberships WHERE company_id = ${companyId} AND year >= ${year - 1} ORDER BY year DESC, (paid_on IS NULL) DESC, member`,
    sql<Day[]>`SELECT id, to_char(day,'YYYY-MM-DD') AS day, greenfee::float8 AS greenfee, range::float8 AS range, shop::float8 AS shop, carts::float8 AS carts FROM golf_days WHERE company_id = ${companyId} ORDER BY day DESC LIMIT 31`,
  ]);
  const years = [...new Set([year, ...members.map((m) => m.year)])].sort((a, b) => b - a);
  const seasons = await Promise.all(years.map((y) => season(sql, companyId, y)));
  return {
    members: members.map((m) => ({ ...m, late: !m.paid_on && m.invoiced_on < late })), days,
    seasons: seasons.map((s) => ({ ...s, due: !!s.nextEnd && s.nextEnd <= t && s.remaining > 0 })), year,
  };
}

export async function invoiceMember(actor: Actor, input: Record<string, unknown>) {
  const member = str(input, 'member', { required: true, label: 'Medlem', max: 200 }); const year = int(input, 'year', 'År');
  if (year < 2000 || year > 2100) throw new ValidationError('Ogiltigt år');
  const gross = amt(input, 'gross', 'årsavgiften inklusive moms'); const d = past(input, 'invoiced_on', 'Fakturadatum');
  return sql.begin(async (tx) => {
    await tx`SELECT pg_advisory_xact_lock(hashtext(${'golf_season:' + actor.companyId + ':' + year}))`;
    const r = membershipLines(gross);
    const ins = await tx<{ id: number }[]>`INSERT INTO golf_memberships (company_id, member, year, gross, net, vat, invoiced_on) VALUES (${actor.companyId}, ${member}, ${year}, ${gross}, ${r.net}, ${r.vat}, ${d})
      ON CONFLICT (company_id, member, year) DO NOTHING RETURNING id`;
    if (!ins.length) throw new ConflictError('Medlemmen är redan fakturerad för året');
    const [{ n }] = await tx<{ n: number }[]>`SELECT count(*)::int AS n FROM golf_season_recognitions WHERE company_id = ${actor.companyId} AND year = ${year}`;
    if (n >= SEASON.length) throw new ValidationError('Säsongen är redan helt intäktsförd');
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `Årsavgift golf ${year}: ${member}`, lines: fromSigned(r.lines), sourceType: 'golf_membership', sourceId: ins[0].id });
    await tx`UPDATE golf_memberships SET voucher_id = ${v.id} WHERE id = ${ins[0].id}`;
    await auditBy(tx, actor, 'create', 'golf_membership', ins[0].id, { gross, year });
    return r.vat;
  });
}

export async function memberPaid(actor: Actor, id: number, input: Record<string, unknown>) {
  const d = past(input, 'date', 'Datum'); const bank = bankOf(input);
  return sql.begin(async (tx) => {
    const [m] = await tx<Member[]>`SELECT ${MEM} FROM golf_memberships WHERE id = ${id} AND company_id = ${actor.companyId} FOR UPDATE`;
    if (!m) throw new NotFoundError('Avgiften');
    if (m.paid_on) throw new ConflictError('Avgiften är redan betald');
    if (d < m.invoiced_on) throw new ValidationError('Datum före fakturadatum');
    const lines = paidLines(m.gross, bank);
    await ensure(tx, actor.companyId, lines);
    await createVoucher(tx, { actor, date: d, description: `Betald årsavgift golf ${m.year}: ${m.member}`, lines: fromSigned(lines), sourceType: 'golf_member_paid', sourceId: id });
    await tx`UPDATE golf_memberships SET paid_on = ${d} WHERE id = ${id}`;
    await auditBy(tx, actor, 'paid', 'golf_membership', id, {});
    return m.gross;
  });
}

/** Intäktsför nästa avslutade säsongsmånad för året */
export async function recognizeMonth(actor: Actor, input: Record<string, unknown>) {
  const year = int(input, 'year', 'År');
  return sql.begin(async (tx) => {
    await tx`SELECT pg_advisory_xact_lock(hashtext(${'golf_season:' + actor.companyId + ':' + year}))`;
    const s = await season(tx, actor.companyId, year);
    if (!s.next || !s.nextEnd) throw new ConflictError('Säsongen är redan helt intäktsförd');
    if (s.nextEnd > today()) throw new ValidationError(`Månaden är inte slut förrän ${s.nextEnd}`);
    if (s.remaining <= 0) throw new ValidationError('Det finns inga årsavgifter att intäktsföra');
    const ins = await tx<{ id: number }[]>`INSERT INTO golf_season_recognitions (company_id, year, month, amount) VALUES (${actor.companyId}, ${year}, ${s.next}, ${s.amount}) ON CONFLICT (company_id, year, month) DO NOTHING RETURNING id`;
    if (!ins.length) throw new ConflictError('Månaden är redan intäktsförd');
    const [{ last }] = await tx<{ last: string | null }[]>`SELECT to_char(max(invoiced_on),'YYYY-MM-DD') AS last FROM golf_memberships WHERE company_id = ${actor.companyId} AND year = ${year}`;
    const vdate = last && last > s.nextEnd ? last : s.nextEnd;
    const lines = recognizeLines(s.amount);
    await ensure(tx, actor.companyId, lines);
    const v = await createVoucher(tx, { actor, date: vdate, description: `Årsavgifter golf ${year}, säsongsmånad ${s.next}`, lines: fromSigned(lines), sourceType: 'golf_season', sourceId: ins[0].id });
    await tx`UPDATE golf_season_recognitions SET voucher_id = ${v.id} WHERE id = ${ins[0].id}`;
    await auditBy(tx, actor, 'recognize', 'golf_season', ins[0].id, { year, month: s.next, amount: s.amount });
    return s.amount;
  });
}

export async function bookDay(actor: Actor, input: Record<string, unknown>) {
  const d = past(input, 'day', 'Datum');
  const greenfee = amt(input, 'greenfee', 'greenfee', false), range = amt(input, 'range', 'rangebollar', false), shop = amt(input, 'shop', 'shop', false), carts = amt(input, 'carts', 'golfbilar', false);
  if (!greenfee && !range && !shop && !carts) throw new ValidationError('Dagen har inga belopp att bokföra');
  const bank = bankOf(input);
  return sql.begin(async (tx) => {
    const ins = await tx<{ id: number }[]>`INSERT INTO golf_days (company_id, day, greenfee, range, shop, carts) VALUES (${actor.companyId}, ${d}, ${greenfee}, ${range}, ${shop}, ${carts}) ON CONFLICT (company_id, day) DO NOTHING RETURNING id`;
    if (!ins.length) throw new ConflictError('Dagen är redan bokförd');
    const r = dayLines({ greenfee, range, shop, carts, bank });
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `Dagskassa golf ${d}`, lines: fromSigned(r.lines), sourceType: 'golf_day', sourceId: ins[0].id });
    await tx`UPDATE golf_days SET voucher_id = ${v.id} WHERE id = ${ins[0].id}`;
    await auditBy(tx, actor, 'create', 'golf_day', ins[0].id, { greenfee, range, shop, carts });
    return r.vat;
  });
}

/** Att göra: årets avgifter som är obetalda efter 30 dagar */
export async function todoCount(companyId: number) {
  const [r] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM golf_memberships WHERE company_id = ${companyId} AND paid_on IS NULL AND invoiced_on < ${addDays(today(), -MEMBER_LATE_DAYS)}`;
  return r.n;
}
