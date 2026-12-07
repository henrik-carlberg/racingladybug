import 'server-only';
import { sql, type Tx } from '@/lib/db';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors';
import { auditBy } from '@/lib/server/audit';
import { createVoucher } from '@/lib/server/ledger';
import { fromSigned } from '@/lib/ledger-lines';
import { parseAmount } from '@/lib/money';
import { addDays, today } from '@/lib/format';
import { maskPnr, normPnr, validPnr } from '@/lib/cleaning';
import { rutOf } from '@/lib/moving';
import { date, int, str } from './input';
import type { Actor } from './actor';
import { lockBuyer, reductionUsed, rutRemaining } from './reduction-usage';
import { ACCOUNTS, SEASON, UNPAID_WARN_DAYS, calloutLines, contractLines, jobLines, monthEndOf, paidLines, recognizeLines, seasonMonths, seasonStart, share } from '@/lib/garden';

const NAMES: Record<number, string> = { [ACCOUNTS.garden]: 'Trädgårdstjänster, 25 % moms', [ACCOUNTS.plants]: 'Försäljning växter och material, 25 % moms', [ACCOUNTS.snow]: 'Snöröjning, 25 % moms',
  [ACCOUNTS.deferred]: 'Förutbetalda snöröjningsavtal', [ACCOUNTS.rut]: 'Fordran Skatteverket ROT/RUT', [ACCOUNTS.vat25]: 'Utgående moms 25 %', [ACCOUNTS.receivable]: 'Kundfordringar' };
const ensure = async (tx: Tx, companyId: number, lines: { account: number }[]) => { for (const l of lines) if (NAMES[l.account]) await tx`INSERT INTO accounts (company_id, number, name) VALUES (${companyId}, ${l.account}, ${NAMES[l.account]}) ON CONFLICT DO NOTHING`; };
const bankOf = (input: Record<string, unknown>) => { const b = int(input, 'bank_account', 'Bankkonto'); if (b < 1900 || b > 1999) throw new ValidationError('Välj ett bankkonto (19xx)'); return b; };
const amt = (input: Record<string, unknown>, k: string, label: string, required = true) => { const s = str(input, k); if (!s) { if (required) throw new ValidationError(`Ange ${label}`); return 0; } const a = parseAmount(s); if (a == null || a < 0 || (required && a === 0)) throw new ValidationError(`Ogiltigt belopp: ${label}`); return a; };
const past = (input: Record<string, unknown>, k: string, label: string) => { const d = date(input, k, label); if (d > today()) throw new ValidationError('Datum framåt i tiden'); return d; };
const seasonOf = (input: Record<string, unknown>) => { const s = int(input, 'season', 'Säsong'); if (s < 2000 || s > 2100) throw new ValidationError('Ogiltig säsong'); return s; };

type Contract = { id: number; customer: string; season: number; gross: number; net: number; invoiced_on: string; due_on: string; paid_on: string | null };
const C = sql`id, customer, season, gross::float8 AS gross, net::float8 AS net, to_char(invoiced_on,'YYYY-MM-DD') AS invoiced_on, to_char(due_on,'YYYY-MM-DD') AS due_on, to_char(paid_on,'YYYY-MM-DD') AS paid_on`;

/** Säsongens förskott, intäktsfört och nästa månad att intäktsföra */
async function season(db: Tx | typeof sql, companyId: number, s: number) {
  const [r] = await db<{ net: number; done: number }[]>`SELECT
    (SELECT coalesce(sum(net),0)::float8 FROM gd_contracts WHERE company_id = ${companyId} AND season = ${s}) AS net,
    (SELECT coalesce(sum(amount),0)::float8 FROM gd_recognitions WHERE company_id = ${companyId} AND season = ${s}) AS done`;
  const doneMonths = (await db<{ month: string }[]>`SELECT month FROM gd_recognitions WHERE company_id = ${companyId} AND season = ${s}`).map((x) => x.month);
  const left = seasonMonths(s).filter((m) => !doneMonths.includes(m));
  const next = left[0] ?? null;
  return { season: s, net: r.net, done: r.done, remaining: r.net - r.done, next, nextEnd: next ? monthEndOf(next) : null, amount: next ? share(r.net - r.done, left.length) : 0 };
}
/** Säsongen som pågår eller står närmast i tur: november–mars hör till året då säsongen börjar */
const currentSeason = (t: string) => { const y = Number(t.slice(0, 4)), m = Number(t.slice(5, 7)); return m <= 3 ? y - 1 : y; };

export async function overview(companyId: number) {
  const t = today(), cur = currentSeason(t), warnFrom = addDays(seasonStart(cur), -UNPAID_WARN_DAYS);
  const [jobs, contracts] = await Promise.all([
    sql<{ id: number; customer: string; kind: string; pnr: string | null; day: string; labour: number; plants: number; vat: number; rut: number }[]>`SELECT id, customer, kind, pnr, to_char(day,'YYYY-MM-DD') AS day,
      labour::float8 AS labour, plants::float8 AS plants, vat::float8 AS vat, rut::float8 AS rut FROM gd_jobs WHERE company_id = ${companyId} ORDER BY day DESC, id DESC LIMIT 50`,
    sql<Contract[]>`SELECT ${C} FROM gd_contracts WHERE company_id = ${companyId} AND season >= ${cur - 1} ORDER BY season DESC, customer`,
  ]);
  const seasons = [...new Set([cur, ...contracts.map((c) => c.season)])].sort((a, b) => b - a);
  const ss = await Promise.all(seasons.map((s) => season(sql, companyId, s)));
  const callouts = contracts.length ? await sql<{ contract_id: number; n: number; gross: number }[]>`SELECT contract_id, count(*)::int AS n, sum(gross)::float8 AS gross FROM gd_callouts
    WHERE company_id = ${companyId} AND contract_id IN ${sql(contracts.map((c) => c.id))} GROUP BY contract_id` : [];
  return {
    jobs: jobs.map((j) => ({ ...j, pnr: j.pnr ? maskPnr(j.pnr) : null })),
    contracts: contracts.map((c) => ({ ...c, callouts: callouts.find((x) => x.contract_id === c.id) ?? null,
      // Varning: obetalt när säsongen närmar sig eller pågår
      warn: !c.paid_on && c.due_on < t && t >= addDays(seasonStart(c.season), -UNPAID_WARN_DAYS) && t <= monthEndOf(`${c.season + 1}-03`) })),
    seasons: ss.map((s) => ({ ...s, due: !!s.nextEnd && s.nextEnd <= t && s.remaining > 0 })), cur, warnFrom,
  };
}

export async function addJob(actor: Actor, input: Record<string, unknown>) {
  const customer = str(input, 'customer', { required: true, label: 'Kund', max: 200 }); const kind = str(input, 'kind');
  if (kind !== 'private' && kind !== 'business') throw new ValidationError('Välj kundtyp');
  let pnr: string | null = null;
  if (kind === 'private') { pnr = normPnr(str(input, 'pnr', { required: true, label: 'Personnummer (för RUT)', max: 15 })); if (!validPnr(pnr)) throw new ValidationError('Ange köparens personnummer med tolv siffror (ÅÅÅÅMMDDNNNN)'); }
  const labour = amt(input, 'labour', 'arbetskostnaden exklusive moms'); const plants = amt(input, 'plants', 'växter och material', false);
  const d = past(input, 'day', 'Fakturadatum');
  return sql.begin(async (tx) => {
    let rut = 0;
    if (pnr) { await lockBuyer(tx, actor.companyId, pnr); rut = rutOf(labour, rutRemaining(await reductionUsed(tx, actor.companyId, pnr, d.slice(0, 4)))); }
    const r = jobLines({ labour, plants, rut });
    const [ins] = await tx<{ id: number }[]>`INSERT INTO gd_jobs (company_id, customer, kind, pnr, day, labour, plants, vat, rut) VALUES (${actor.companyId}, ${customer}, ${kind}, ${pnr}, ${d}, ${labour}, ${plants}, ${r.vat}, ${rut}) RETURNING id`;
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `Trädgårdsarbete: ${customer}`, lines: fromSigned(r.lines), sourceType: 'gd_job', sourceId: ins.id });
    await tx`UPDATE gd_jobs SET voucher_id = ${v.id} WHERE id = ${ins.id}`;
    await auditBy(tx, actor, 'create', 'gd_job', ins.id, { labour, plants, rut });
    return { gross: r.gross, rut };
  });
}

export async function addContract(actor: Actor, input: Record<string, unknown>) {
  const customer = str(input, 'customer', { required: true, label: 'Kund', max: 200 }); const s = seasonOf(input);
  const gross = amt(input, 'gross', 'säsongsavgiften inklusive moms'); const d = past(input, 'invoiced_on', 'Fakturadatum');
  const dueOn = date(input, 'due_on', 'Förfallodag');
  if (dueOn < d) throw new ValidationError('Förfallodagen är före fakturadatum');
  return sql.begin(async (tx) => {
    await tx`SELECT pg_advisory_xact_lock(hashtext(${'gd_season:' + actor.companyId + ':' + s}))`;
    const [{ n }] = await tx<{ n: number }[]>`SELECT count(*)::int AS n FROM gd_recognitions WHERE company_id = ${actor.companyId} AND season = ${s}`;
    if (n >= SEASON.length) throw new ValidationError('Säsongen är redan helt intäktsförd');
    const r = contractLines(gross);
    const ins = await tx<{ id: number }[]>`INSERT INTO gd_contracts (company_id, customer, season, gross, net, vat, invoiced_on, due_on) VALUES (${actor.companyId}, ${customer}, ${s}, ${gross}, ${r.net}, ${r.vat}, ${d}, ${dueOn})
      ON CONFLICT (company_id, customer, season) DO NOTHING RETURNING id`;
    if (!ins.length) throw new ConflictError('Kunden har redan ett avtal för säsongen');
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `Snöröjningsavtal ${s}/${s + 1}: ${customer}`, lines: fromSigned(r.lines), sourceType: 'gd_contract', sourceId: ins[0].id });
    await tx`UPDATE gd_contracts SET voucher_id = ${v.id} WHERE id = ${ins[0].id}`;
    await auditBy(tx, actor, 'create', 'gd_contract', ins[0].id, { gross, season: s });
    return r.net;
  });
}

export async function contractPaid(actor: Actor, id: number, input: Record<string, unknown>) {
  const d = past(input, 'date', 'Betaldatum'); const bank = bankOf(input);
  return sql.begin(async (tx) => {
    const [c] = await tx<Contract[]>`SELECT ${C} FROM gd_contracts WHERE id = ${id} AND company_id = ${actor.companyId} FOR UPDATE`;
    if (!c) throw new NotFoundError('Avtalet');
    if (c.paid_on) throw new ConflictError('Avtalet är redan betalt');
    if (d < c.invoiced_on) throw new ValidationError('Betaldatum före fakturadatum');
    const lines = paidLines(c.gross, bank);
    await ensure(tx, actor.companyId, lines);
    await createVoucher(tx, { actor, date: d, description: `Betalt snöröjningsavtal ${c.season}/${c.season + 1}: ${c.customer}`, lines: fromSigned(lines), sourceType: 'gd_contract_paid', sourceId: id });
    await tx`UPDATE gd_contracts SET paid_on = ${d} WHERE id = ${id}`;
    await auditBy(tx, actor, 'paid', 'gd_contract', id, {});
    return c.gross;
  });
}

/** Intäktsför nästa avslutade säsongsmånad */
export async function recognizeMonth(actor: Actor, input: Record<string, unknown>) {
  const s = seasonOf(input);
  return sql.begin(async (tx) => {
    await tx`SELECT pg_advisory_xact_lock(hashtext(${'gd_season:' + actor.companyId + ':' + s}))`;
    const x = await season(tx, actor.companyId, s);
    if (!x.next || !x.nextEnd) throw new ConflictError('Säsongen är redan helt intäktsförd');
    if (x.nextEnd > today()) throw new ValidationError(`Månaden är inte slut förrän ${x.nextEnd}`);
    if (x.remaining <= 0) throw new ValidationError('Det finns inga avtal att intäktsföra');
    const ins = await tx<{ id: number }[]>`INSERT INTO gd_recognitions (company_id, season, month, amount) VALUES (${actor.companyId}, ${s}, ${x.next}, ${x.amount}) ON CONFLICT (company_id, season, month) DO NOTHING RETURNING id`;
    if (!ins.length) throw new ConflictError('Månaden är redan intäktsförd');
    const [{ last }] = await tx<{ last: string | null }[]>`SELECT to_char(max(invoiced_on),'YYYY-MM-DD') AS last FROM gd_contracts WHERE company_id = ${actor.companyId} AND season = ${s}`;
    const vdate = last && last > x.nextEnd ? last : x.nextEnd;
    const lines = recognizeLines(x.amount);
    await ensure(tx, actor.companyId, lines);
    const v = await createVoucher(tx, { actor, date: vdate, description: `Snöröjningsavtal ${s}/${s + 1}, ${x.next}`, lines: fromSigned(lines), sourceType: 'gd_recognition', sourceId: ins[0].id });
    await tx`UPDATE gd_recognitions SET voucher_id = ${v.id} WHERE id = ${ins[0].id}`;
    await auditBy(tx, actor, 'recognize', 'gd_season', ins[0].id, { season: s, month: x.next, amount: x.amount });
    return { month: x.next, amount: x.amount };
  });
}

export async function addCallout(actor: Actor, id: number, input: Record<string, unknown>) {
  const description = str(input, 'description', { required: true, label: 'Beskrivning', max: 200 }); const gross = amt(input, 'gross', 'utryckningen inklusive moms');
  const d = past(input, 'day', 'Datum');
  return sql.begin(async (tx) => {
    const [c] = await tx<Contract[]>`SELECT ${C} FROM gd_contracts WHERE id = ${id} AND company_id = ${actor.companyId} FOR UPDATE`;
    if (!c) throw new NotFoundError('Avtalet');
    const r = calloutLines(gross);
    const [ins] = await tx<{ id: number }[]>`INSERT INTO gd_callouts (company_id, contract_id, day, description, gross, vat) VALUES (${actor.companyId}, ${id}, ${d}, ${description}, ${gross}, ${r.vat}) RETURNING id`;
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `Extra utryckning: ${c.customer} – ${description}`, lines: fromSigned(r.lines), sourceType: 'gd_callout', sourceId: ins.id });
    await tx`UPDATE gd_callouts SET voucher_id = ${v.id} WHERE id = ${ins.id}`;
    await auditBy(tx, actor, 'callout', 'gd_contract', id, { gross });
    return gross;
  });
}

/** Att göra: obetalda snöröjningsavtal förbi förfallodagen när säsongen närmar sig eller pågår */
export async function todoCount(companyId: number) {
  const t = today(), cur = currentSeason(t);
  if (t < addDays(seasonStart(cur), -UNPAID_WARN_DAYS) || t > monthEndOf(`${cur + 1}-03`)) return 0;
  const [r] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM gd_contracts WHERE company_id = ${companyId} AND season = ${cur} AND paid_on IS NULL AND due_on < ${t}`;
  return r.n;
}
