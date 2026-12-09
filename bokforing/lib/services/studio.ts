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
import { ACCOUNTS, costLines, packageValue, parseHours, prepaidLines, recognizeLines, sessionLines } from '@/lib/studio';

const NAMES: Record<number, string> = { [ACCOUNTS.hours]: 'Studiotimmar, 25 % moms', [ACCOUNTS.sponsor]: 'Poddsponsring, 25 % moms', [ACCOUNTS.packages]: 'Förbetalda timpaket',
  [ACCOUNTS.sponsorDeferred]: 'Förbetald sponsring, ej publicerade avsnitt', [ACCOUNTS.production]: 'Produktionskostnader podd', [ACCOUNTS.vat25]: 'Utgående moms 25 %', [ACCOUNTS.inVat]: 'Ingående moms' };
const ensure = async (tx: Tx, companyId: number, lines: { account: number }[]) => { for (const l of lines) if (NAMES[l.account]) await tx`INSERT INTO accounts (company_id, number, name) VALUES (${companyId}, ${l.account}, ${NAMES[l.account]}) ON CONFLICT DO NOTHING`; };
const bankOf = (input: Record<string, unknown>) => { const b = int(input, 'bank_account', 'Bankkonto'); if (b < 1900 || b > 1999) throw new ValidationError('Välj ett bankkonto (19xx)'); return b; };
const amt = (input: Record<string, unknown>, k: string, label: string, required = true) => { const s = str(input, k); if (!s) { if (required) throw new ValidationError(`Ange ${label}`); return 0; } const a = parseAmount(s); if (a == null || a < 0 || (required && a === 0)) throw new ValidationError(`Ogiltigt belopp: ${label}`); return a; };
const past = (input: Record<string, unknown>, k: string, label: string) => { const d = date(input, k, label); if (d > today()) throw new ValidationError('Datum framåt i tiden'); return d; };
const h = (n: number) => String(n).replace('.', ',');
const hoursOf = (input: Record<string, unknown>) => { const v = parseHours(str(input, 'hours')); if (v == null) throw new ValidationError('Ange timmar i hela eller halva timmar'); return v; };
type Pkg = { id: number; client: string; hours: number; used: number; gross: number; net: number; recognized: number; sold_on: string };
const PCOLS = sql`id, client, hours::float8 AS hours, used::float8 AS used, gross::float8 AS gross, net::float8 AS net, recognized::float8 AS recognized, to_char(sold_on,'YYYY-MM-DD') AS sold_on`;
type Sponsor = { id: number; show: string; sponsor: string; episode: string; gross: number; net: number; paid_on: string; published_on: string | null };

export async function overview(companyId: number) {
  const t = today();
  const [packages, sessions, shows, sponsors] = await Promise.all([
    sql<Pkg[]>`SELECT ${PCOLS} FROM rs_packages WHERE company_id = ${companyId} ORDER BY (used < hours) DESC, sold_on DESC, id DESC LIMIT 100`,
    sql<{ id: number; client: string; day: string; hours: number; net: number; package_id: number | null }[]>`SELECT id, client, to_char(day,'YYYY-MM-DD') AS day, hours::float8 AS hours, net::float8 AS net, package_id FROM rs_sessions WHERE company_id = ${companyId} ORDER BY day DESC, id DESC LIMIT 30`,
    sql<{ id: number; name: string; earned: number; deferred: number; cost: number }[]>`SELECT s.id, s.name,
      coalesce((SELECT sum(net) FROM rs_sponsors p WHERE p.show_id = s.id AND p.published_on IS NOT NULL),0)::float8 AS earned,
      coalesce((SELECT sum(net) FROM rs_sponsors p WHERE p.show_id = s.id AND p.published_on IS NULL),0)::float8 AS deferred,
      coalesce((SELECT sum(net) FROM rs_costs c WHERE c.show_id = s.id),0)::float8 AS cost FROM rs_shows s WHERE s.company_id = ${companyId} ORDER BY s.name`,
    sql<Sponsor[]>`SELECT p.id, s.name AS show, p.sponsor, p.episode, p.gross::float8 AS gross, p.net::float8 AS net, to_char(p.paid_on,'YYYY-MM-DD') AS paid_on, to_char(p.published_on,'YYYY-MM-DD') AS published_on
      FROM rs_sponsors p JOIN rs_shows s ON s.id = p.show_id WHERE p.company_id = ${companyId} AND (p.published_on IS NULL OR p.published_on >= ${addDays(t, -90)}) ORDER BY p.published_on IS NOT NULL, p.paid_on, p.id LIMIT 100`,
  ]);
  return { packages, sessions, shows: shows.map((s) => ({ ...s, result: s.earned - s.cost })), sponsors: sponsors.map((p) => ({ ...p, late: !p.published_on && p.paid_on < addDays(t, -30) })) };
}

export async function sellPackage(actor: Actor, input: Record<string, unknown>) {
  const client = str(input, 'client', { required: true, label: 'Kund', max: 200 }); const hours = hoursOf(input); const gross = amt(input, 'gross', 'priset inklusive moms'); const d = past(input, 'sold_on', 'Såld'); const bank = bankOf(input);
  return sql.begin(async (tx) => {
    const r = prepaidLines(gross, bank, ACCOUNTS.packages);
    const [ins] = await tx<{ id: number }[]>`INSERT INTO rs_packages (company_id, client, hours, gross, net, sold_on) VALUES (${actor.companyId}, ${client}, ${hours}, ${gross}, ${r.net}, ${d}) RETURNING id`;
    await ensure(tx, actor.companyId, r.lines);
    await createVoucher(tx, { actor, date: d, description: `Timpaket ${h(hours)} h: ${client}`, lines: fromSigned(r.lines), sourceType: 'studio_package', sourceId: ins.id });
    await auditBy(tx, actor, 'sell_package', 'rs_package', ins.id, { hours, gross });
    return r.vat;
  });
}

/** Studiopass: betalas direkt (timmar × timpris exkl. moms) eller dras från ett timpaket */
export async function session(actor: Actor, input: Record<string, unknown>) {
  const client = str(input, 'client', { required: true, label: 'Kund', max: 200 }); const hours = hoursOf(input); const d = past(input, 'day', 'Datum');
  const pkgId = str(input, 'package_id') ? int(input, 'package_id', 'Timpaket') : 0;
  return sql.begin(async (tx) => {
    let net = 0, lines; let label = '';
    if (pkgId) {
      const [p] = await tx<Pkg[]>`SELECT ${PCOLS} FROM rs_packages WHERE id = ${pkgId} AND company_id = ${actor.companyId} FOR UPDATE`;
      if (!p) throw new NotFoundError('Timpaketet finns inte'); if (d < p.sold_on) throw new ValidationError(`Timpaketet såldes ${p.sold_on}`);
      if (p.used + hours > p.hours) throw new ConflictError(`Timpaketet har ${h(p.hours - p.used)} timmar kvar`);
      net = packageValue(p.net, p.hours, p.used, hours); lines = recognizeLines(net, ACCOUNTS.packages, ACCOUNTS.hours); label = ` (timpaket ${p.client})`;
      await tx`UPDATE rs_packages SET used = used + ${hours}, recognized = recognized + ${net} WHERE id = ${pkgId}`;
    } else {
      const rate = amt(input, 'rate', 'timpriset exklusive moms'); const r = sessionLines(hours, rate, bankOf(input)); net = r.net; lines = r.lines;
    }
    const [ins] = await tx<{ id: number }[]>`INSERT INTO rs_sessions (company_id, client, day, hours, net, package_id) VALUES (${actor.companyId}, ${client}, ${d}, ${hours}, ${net}, ${pkgId || null}) RETURNING id`;
    await ensure(tx, actor.companyId, lines);
    await createVoucher(tx, { actor, date: d, description: `Studiotid ${h(hours)} h: ${client}${label}`, lines: fromSigned(lines), sourceType: 'studio_session', sourceId: ins.id });
    await auditBy(tx, actor, 'session', 'rs_session', ins.id, { hours, net, package: pkgId || null });
    return net;
  });
}

export async function addShow(actor: Actor, input: Record<string, unknown>) {
  const name = str(input, 'name', { required: true, label: 'Podd', max: 200 });
  const [ins] = await sql<{ id: number }[]>`INSERT INTO rs_shows (company_id, name) VALUES (${actor.companyId}, ${name}) ON CONFLICT (company_id, name) DO NOTHING RETURNING id`;
  if (!ins) throw new ConflictError(`Det finns redan en podd som heter ${name}`);
  await auditBy(sql, actor, 'add_show', 'rs_show', ins.id, {});
  return name;
}
async function showOf(tx: Tx, companyId: number, id: number) {
  const [s] = await tx<{ id: number; name: string }[]>`SELECT id, name FROM rs_shows WHERE id = ${id} AND company_id = ${companyId} FOR UPDATE`;
  if (!s) throw new NotFoundError('Podden finns inte'); return s;
}

/** Sponsring betalas i förväg: moms nu, intäkt när avsnittet publiceras */
export async function sponsor(actor: Actor, input: Record<string, unknown>) {
  const showId = int(input, 'show_id', 'Podd'); const name = str(input, 'sponsor', { required: true, label: 'Sponsor', max: 200 }); const episode = str(input, 'episode', { required: true, label: 'Avsnitt', max: 100 });
  const gross = amt(input, 'gross', 'beloppet inklusive moms'); const d = past(input, 'paid_on', 'Betald'); const bank = bankOf(input);
  return sql.begin(async (tx) => {
    const s = await showOf(tx, actor.companyId, showId); const r = prepaidLines(gross, bank, ACCOUNTS.sponsorDeferred);
    const [ins] = await tx<{ id: number }[]>`INSERT INTO rs_sponsors (company_id, show_id, sponsor, episode, gross, net, paid_on) VALUES (${actor.companyId}, ${showId}, ${name}, ${episode}, ${gross}, ${r.net}, ${d})
      ON CONFLICT (show_id, sponsor, episode) DO NOTHING RETURNING id`;
    if (!ins) throw new ConflictError(`${name} sponsrar redan ${s.name} avsnitt ${episode}`);
    await ensure(tx, actor.companyId, r.lines);
    await createVoucher(tx, { actor, date: d, description: `Sponsring ${s.name} avsnitt ${episode}: ${name}`, lines: fromSigned(r.lines), sourceType: 'studio_sponsor', sourceId: ins.id });
    await auditBy(tx, actor, 'sponsor', 'rs_sponsor', ins.id, { gross });
    return r.vat;
  });
}

export async function publish(actor: Actor, id: number, input: Record<string, unknown>) {
  const d = past(input, 'day', 'Publicerad');
  return sql.begin(async (tx) => {
    const [p] = await tx<Sponsor[]>`SELECT p.id, s.name AS show, p.sponsor, p.episode, p.gross::float8 AS gross, p.net::float8 AS net, to_char(p.paid_on,'YYYY-MM-DD') AS paid_on, to_char(p.published_on,'YYYY-MM-DD') AS published_on
      FROM rs_sponsors p JOIN rs_shows s ON s.id = p.show_id WHERE p.id = ${id} AND p.company_id = ${actor.companyId} FOR UPDATE OF p`;
    if (!p) throw new NotFoundError('Sponsringen finns inte'); if (p.published_on) throw new ConflictError(`Avsnitt ${p.episode} är redan publicerat`); if (d < p.paid_on) throw new ValidationError('Publicerat före betalningen');
    const l = recognizeLines(p.net, ACCOUNTS.sponsorDeferred, ACCOUNTS.sponsor); await ensure(tx, actor.companyId, l);
    await createVoucher(tx, { actor, date: d, description: `Publicerat ${p.show} avsnitt ${p.episode}: sponsring ${p.sponsor}`, lines: fromSigned(l), sourceType: 'studio_publish', sourceId: id });
    await tx`UPDATE rs_sponsors SET published_on = ${d} WHERE id = ${id}`;
    await auditBy(tx, actor, 'publish', 'rs_sponsor', id, { net: p.net });
    return p.net;
  });
}

export async function showCost(actor: Actor, id: number, input: Record<string, unknown>) {
  const what = str(input, 'what', { required: true, label: 'Kostnad', max: 200 }); const gross = amt(input, 'gross', 'beloppet inklusive moms');
  const rate = int(input, 'rate', 'Moms'); if (![0, 6, 12, 25].includes(rate)) throw new ValidationError('Välj momssats'); const d = past(input, 'day', 'Datum'); const bank = bankOf(input);
  return sql.begin(async (tx) => {
    const s = await showOf(tx, actor.companyId, id); const r = costLines(gross, rate, bank);
    const [ins] = await tx<{ id: number }[]>`INSERT INTO rs_costs (company_id, show_id, what, net, day) VALUES (${actor.companyId}, ${id}, ${what}, ${r.net}, ${d}) RETURNING id`;
    await ensure(tx, actor.companyId, r.lines);
    await createVoucher(tx, { actor, date: d, description: `${s.name}: ${what}`, lines: fromSigned(r.lines), sourceType: 'studio_cost', sourceId: ins.id });
    await auditBy(tx, actor, 'show_cost', 'rs_cost', ins.id, { net: r.net });
    return r.net;
  });
}

/** Att göra: sponsring betald för mer än 30 dagar sedan där avsnittet inte publicerats */
export async function todoCount(companyId: number) {
  const [r] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM rs_sponsors WHERE company_id = ${companyId} AND published_on IS NULL AND paid_on < ${addDays(today(), -30)}`; return r.n;
}
