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
import { parseHours } from '@/lib/architect';
import { monthEndOf, share } from '@/lib/garden';
import { ACCOUNTS, SEASON, currentSeason, dayLines, passLines, perDay, recognizeLines, seasonMonths, seasonStart, snowLines } from '@/lib/ski';

const NAMES: Record<number, string> = { [ACCOUNTS.lift]: 'Liftkort, 6 % moms', [ACCOUNTS.other]: 'Uthyrning och skidskola, 25 % moms', [ACCOUNTS.deferred]: 'Förutbetalda säsongskort',
  [ACCOUNTS.snow]: 'Snötillverkning', [ACCOUNTS.vat6]: 'Utgående moms 6 %', [ACCOUNTS.vat25]: 'Utgående moms 25 %', [ACCOUNTS.inVat]: 'Ingående moms' };
const ensure = async (tx: Tx, companyId: number, lines: { account: number }[]) => { for (const l of lines) if (NAMES[l.account]) await tx`INSERT INTO accounts (company_id, number, name) VALUES (${companyId}, ${l.account}, ${NAMES[l.account]}) ON CONFLICT DO NOTHING`; };
const bankOf = (input: Record<string, unknown>) => { const b = int(input, 'bank_account', 'Bankkonto'); if (b < 1900 || b > 1999) throw new ValidationError('Välj ett bankkonto (19xx)'); return b; };
const amt = (input: Record<string, unknown>, k: string, label: string, required = true) => { const s = str(input, k); if (!s) { if (required) throw new ValidationError(`Ange ${label}`); return 0; } const a = parseAmount(s); if (a == null || a < 0 || (required && a === 0)) throw new ValidationError(`Ogiltigt belopp: ${label}`); return a; };
const past = (input: Record<string, unknown>, k: string, label: string) => { const d = date(input, k, label); if (d > today()) throw new ValidationError('Datum framåt i tiden'); return d; };
const seasonOf = (input: Record<string, unknown>) => { const s = int(input, 'season', 'Säsong'); if (s < 2000 || s > 2100) throw new ValidationError('Ogiltig säsong'); return s; };

async function season(db: Tx | typeof sql, companyId: number, s: number) {
  const [r] = await db<{ net: number; done: number; n: number }[]>`SELECT
    (SELECT coalesce(sum(net),0)::float8 FROM ski_passes WHERE company_id = ${companyId} AND season = ${s}) AS net,
    (SELECT count(*)::int FROM ski_passes WHERE company_id = ${companyId} AND season = ${s}) AS n,
    (SELECT coalesce(sum(amount),0)::float8 FROM ski_recognitions WHERE company_id = ${companyId} AND season = ${s}) AS done`;
  const doneMonths = (await db<{ month: string }[]>`SELECT month FROM ski_recognitions WHERE company_id = ${companyId} AND season = ${s}`).map((x) => x.month);
  const left = seasonMonths(s).filter((m) => !doneMonths.includes(m));
  const next = left[0] ?? null;
  return { season: s, passes: r.n, net: r.net, done: r.done, remaining: r.net - r.done, next, nextEnd: next ? monthEndOf(next) : null, amount: next ? share(r.net - r.done, left.length) : 0 };
}

export async function overview(companyId: number) {
  const t = today(), cur = currentSeason(t), months = seasonMonths(cur);
  const [days, passes, snow, stats] = await Promise.all([
    sql<{ id: number; day: string; lift: number; rental: number; school: number }[]>`SELECT id, to_char(day,'YYYY-MM-DD') AS day, lift::float8 AS lift, rental::float8 AS rental, school::float8 AS school FROM ski_days WHERE company_id = ${companyId} ORDER BY day DESC LIMIT 31`,
    sql<{ id: number; season: number; holder: string; gross: number; sold_on: string }[]>`SELECT id, season, holder, gross::float8 AS gross, to_char(sold_on,'YYYY-MM-DD') AS sold_on FROM ski_passes WHERE company_id = ${companyId} AND season >= ${cur - 1} ORDER BY sold_on DESC, id DESC LIMIT 100`,
    sql<{ id: number; day: string; net: number; hours: number }[]>`SELECT id, to_char(day,'YYYY-MM-DD') AS day, net::float8 AS net, hours::float8 AS hours FROM ski_snow WHERE company_id = ${companyId} ORDER BY day DESC LIMIT 31`,
    sql<{ snow: number; days: number }[]>`SELECT
      (SELECT coalesce(sum(net),0)::float8 FROM ski_snow WHERE company_id = ${companyId} AND day BETWEEN ${`${cur}-11-01`} AND ${monthEndOf(months[months.length - 1])}) AS snow,
      (SELECT count(*)::int FROM ski_days WHERE company_id = ${companyId} AND lift > 0 AND day BETWEEN ${seasonStart(cur)} AND ${monthEndOf(months[months.length - 1])}) AS days`,
  ]);
  const seasons = [...new Set([cur, ...passes.map((p) => p.season)])].sort((a, b) => b - a);
  const ss = await Promise.all(seasons.map((s) => season(sql, companyId, s)));
  return { days, passes, snow, cur, snowCost: stats[0].snow, liftDays: stats[0].days, perLiftDay: perDay(stats[0].snow, stats[0].days),
    seasons: ss.map((s) => ({ ...s, due: !!s.nextEnd && s.nextEnd <= t && s.remaining > 0 })) };
}

export async function addDay(actor: Actor, input: Record<string, unknown>) {
  const d = past(input, 'day', 'Datum'); const lift = amt(input, 'lift', 'liftkort', false), rental = amt(input, 'rental', 'uthyrning', false), school = amt(input, 'school', 'skidskola', false);
  if (lift + rental + school === 0) throw new ValidationError('Ange dagens försäljning'); const bank = bankOf(input);
  return sql.begin(async (tx) => {
    const ins = await tx<{ id: number }[]>`INSERT INTO ski_days (company_id, day, lift, rental, school) VALUES (${actor.companyId}, ${d}, ${lift}, ${rental}, ${school}) ON CONFLICT (company_id, day) DO NOTHING RETURNING id`;
    if (!ins.length) throw new ConflictError('Dagen är redan bokförd');
    const r = dayLines({ lift, rental, school, bank });
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `Dagskassa skidanläggning ${d}`, lines: fromSigned(r.lines), sourceType: 'ski_day', sourceId: ins[0].id });
    await tx`UPDATE ski_days SET voucher_id = ${v.id} WHERE id = ${ins[0].id}`;
    await auditBy(tx, actor, 'create', 'ski_day', ins[0].id, { lift, rental, school });
    return { vat6: r.vat6, vat25: r.vat25 };
  });
}

export async function sellPass(actor: Actor, input: Record<string, unknown>) {
  const holder = str(input, 'holder', { required: true, label: 'Kortinnehavare', max: 200 }); const s = seasonOf(input);
  const gross = amt(input, 'gross', 'priset inklusive moms'); const d = past(input, 'sold_on', 'Försäljningsdag'); const bank = bankOf(input);
  return sql.begin(async (tx) => {
    await tx`SELECT pg_advisory_xact_lock(hashtext(${'ski_season:' + actor.companyId + ':' + s}))`;
    const [{ n }] = await tx<{ n: number }[]>`SELECT count(*)::int AS n FROM ski_recognitions WHERE company_id = ${actor.companyId} AND season = ${s}`;
    if (n >= SEASON.length) throw new ValidationError('Säsongen är redan helt intäktsförd');
    const r = passLines(gross, bank);
    const [ins] = await tx<{ id: number }[]>`INSERT INTO ski_passes (company_id, season, holder, gross, net, sold_on) VALUES (${actor.companyId}, ${s}, ${holder}, ${gross}, ${r.net}, ${d}) RETURNING id`;
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `Säsongskort ${s}/${s + 1}: ${holder}`, lines: fromSigned(r.lines), sourceType: 'ski_pass', sourceId: ins.id });
    await tx`UPDATE ski_passes SET voucher_id = ${v.id} WHERE id = ${ins.id}`;
    await auditBy(tx, actor, 'create', 'ski_pass', ins.id, { gross, season: s });
    return r.net;
  });
}

export async function recognizeMonth(actor: Actor, input: Record<string, unknown>) {
  const s = seasonOf(input);
  return sql.begin(async (tx) => {
    await tx`SELECT pg_advisory_xact_lock(hashtext(${'ski_season:' + actor.companyId + ':' + s}))`;
    const x = await season(tx, actor.companyId, s);
    if (!x.next || !x.nextEnd) throw new ConflictError('Säsongen är redan helt intäktsförd');
    if (x.nextEnd > today()) throw new ValidationError(`Månaden är inte slut förrän ${x.nextEnd}`);
    if (x.remaining <= 0) throw new ValidationError('Det finns inga säsongskort att intäktsföra');
    const ins = await tx<{ id: number }[]>`INSERT INTO ski_recognitions (company_id, season, month, amount) VALUES (${actor.companyId}, ${s}, ${x.next}, ${x.amount}) ON CONFLICT (company_id, season, month) DO NOTHING RETURNING id`;
    if (!ins.length) throw new ConflictError('Månaden är redan intäktsförd');
    const [{ last }] = await tx<{ last: string | null }[]>`SELECT to_char(max(sold_on),'YYYY-MM-DD') AS last FROM ski_passes WHERE company_id = ${actor.companyId} AND season = ${s}`;
    const vdate = last && last > x.nextEnd ? last : x.nextEnd;
    const lines = recognizeLines(x.amount);
    await ensure(tx, actor.companyId, lines);
    const v = await createVoucher(tx, { actor, date: vdate, description: `Säsongskort ${s}/${s + 1}, ${x.next}`, lines: fromSigned(lines), sourceType: 'ski_recognition', sourceId: ins[0].id });
    await tx`UPDATE ski_recognitions SET voucher_id = ${v.id} WHERE id = ${ins[0].id}`;
    await auditBy(tx, actor, 'recognize', 'ski_season', ins[0].id, { season: s, month: x.next, amount: x.amount });
    return { month: x.next, amount: x.amount };
  });
}

export async function addSnow(actor: Actor, input: Record<string, unknown>) {
  const d = past(input, 'day', 'Datum'); const gross = amt(input, 'gross', 'kostnaden inklusive moms'); const bank = bankOf(input);
  const hs = str(input, 'hours'); const hours = hs ? parseHours(hs) : 0; if (hours == null || hours > 24) throw new ValidationError('Ange timmar (högst 24)');
  return sql.begin(async (tx) => {
    const r = snowLines(gross, bank);
    const [ins] = await tx<{ id: number }[]>`INSERT INTO ski_snow (company_id, day, gross, net, hours) VALUES (${actor.companyId}, ${d}, ${gross}, ${gross - r.vat}, ${hours}) RETURNING id`;
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `Snötillverkning ${d}`, lines: fromSigned(r.lines), sourceType: 'ski_snow', sourceId: ins.id });
    await tx`UPDATE ski_snow SET voucher_id = ${v.id} WHERE id = ${ins.id}`;
    await auditBy(tx, actor, 'create', 'ski_snow', ins.id, { gross, hours });
    return gross - r.vat;
  });
}

/** Att göra: säsongen har börjat men avslutade månader är inte intäktsförda */
export async function todoCount(companyId: number) {
  const t = today(), cur = currentSeason(t);
  if (t < seasonStart(cur)) return 0;
  const x = await season(sql, companyId, cur);
  return x.nextEnd && x.nextEnd <= t && x.remaining > 0 ? 1 : 0;
}
