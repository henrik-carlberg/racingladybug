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
import { parseKg } from '@/lib/recycling';
import { ACCOUNTS, COSTS, NOTE_DAYS, avgPrice, costLines, noteLines, type CostKind } from '@/lib/fishing';

const NAMES: Record<number, string> = { [ACCOUNTS.sales]: 'Försäljning fisk, 12 % moms', [ACCOUNTS.quota]: 'Kvoter, licenser och avgifter, fiske', [ACCOUNTS.fuel]: 'Bränsle fiskefartyg',
  [ACCOUNTS.receivable]: 'Kundfordringar', [ACCOUNTS.vat12]: 'Utgående moms 12 %', [ACCOUNTS.inVat]: 'Ingående moms' };
const ensure = async (tx: Tx, companyId: number, lines: { account: number }[]) => { for (const l of lines) if (NAMES[l.account]) await tx`INSERT INTO accounts (company_id, number, name) VALUES (${companyId}, ${l.account}, ${NAMES[l.account]}) ON CONFLICT DO NOTHING`; };
const bankOf = (input: Record<string, unknown>) => { const b = int(input, 'bank_account', 'Bankkonto'); if (b < 1900 || b > 1999) throw new ValidationError('Välj ett bankkonto (19xx)'); return b; };
const amt = (input: Record<string, unknown>, k: string, label: string, required = true) => { const s = str(input, k); if (!s) { if (required) throw new ValidationError(`Ange ${label}`); return 0; } const a = parseAmount(s); if (a == null || a < 0 || (required && a === 0)) throw new ValidationError(`Ogiltigt belopp: ${label}`); return a; };
const past = (input: Record<string, unknown>, k: string, label: string) => { const d = date(input, k, label); if (d > today()) throw new ValidationError('Datum framåt i tiden'); return d; };

type Landing = { id: number; species: string; kg: number; day: string; buyer: string; note_no: string | null; note_on: string | null; net: number | null };
const LS = sql`id, species, kg::float8 AS kg, to_char(day,'YYYY-MM-DD') AS day, buyer, note_no, to_char(note_on,'YYYY-MM-DD') AS note_on, net::float8 AS net`;

export async function overview(companyId: number) {
  const t = today(), year = t.slice(0, 4);
  const [landings, species, costs] = await Promise.all([
    sql<Landing[]>`SELECT ${LS} FROM fi_landings WHERE company_id = ${companyId} AND (note_on IS NULL OR day >= ${addDays(t, -60)}) ORDER BY (note_on IS NULL) DESC, day DESC, id DESC LIMIT 200`,
    sql<{ species: string; kg: number; net: number; skg: number }[]>`SELECT species, sum(kg)::float8 AS kg, coalesce(sum(net),0)::float8 AS net, coalesce(sum(kg) FILTER (WHERE net IS NOT NULL),0)::float8 AS skg
      FROM fi_landings WHERE company_id = ${companyId} AND to_char(day,'YYYY') = ${year} GROUP BY species ORDER BY species`,
    sql<{ id: number; kind: CostKind; description: string; gross: number; net: number; day: string }[]>`SELECT id, kind, description, gross::float8 AS gross, net::float8 AS net, to_char(day,'YYYY-MM-DD') AS day
      FROM fi_costs WHERE company_id = ${companyId} ORDER BY day DESC, id DESC LIMIT 30`,
  ]);
  return { year, costs, landings: landings.map((l) => ({ ...l, late: !l.note_on && l.day < addDays(t, -NOTE_DAYS) })), species: species.map((s) => ({ ...s, avg: avgPrice(s.net, s.skg) })) };
}

export async function land(actor: Actor, input: Record<string, unknown>) {
  const species = str(input, 'species', { required: true, label: 'Art', max: 100 }); const kg = parseKg(str(input, 'kg')); if (kg == null) throw new ValidationError('Ange vikten i kilo');
  const buyer = str(input, 'buyer', { required: true, label: 'Förstahandsköpare', max: 200 }); const d = past(input, 'day', 'Landningsdag');
  const [r] = await sql<{ id: number }[]>`INSERT INTO fi_landings (company_id, species, kg, day, buyer) VALUES (${actor.companyId}, ${species}, ${kg}, ${d}, ${buyer}) RETURNING id`;
  await auditBy(sql, actor, 'land', 'fi_landing', r.id, { species, kg });
  return { species, kg };
}

/** Avräkningsnota från förstahandsköparen: fisken säljs med 12 % moms */
export async function note(actor: Actor, id: number, input: Record<string, unknown>) {
  const noteNo = str(input, 'note_no', { required: true, label: 'Notanummer', max: 50 }); const net = amt(input, 'net', 'beloppet exklusive moms'); const d = past(input, 'date', 'Notadatum');
  return sql.begin(async (tx) => {
    const [l] = await tx<Landing[]>`SELECT ${LS} FROM fi_landings WHERE id = ${id} AND company_id = ${actor.companyId} FOR UPDATE`;
    if (!l) throw new NotFoundError('Landningen');
    if (l.note_on) throw new ConflictError('Landningen har redan en avräkningsnota');
    if (d < l.day) throw new ValidationError('Notadatum före landningen');
    const r = noteLines(net);
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `Avräkningsnota ${noteNo}: ${l.species} ${String(l.kg).replace('.', ',')} kg till ${l.buyer}`, lines: fromSigned(r.lines), sourceType: 'fish_note', sourceId: id });
    await tx`UPDATE fi_landings SET note_no = ${noteNo}, note_on = ${d}, net = ${net}, vat = ${r.vat}, voucher_id = ${v.id} WHERE id = ${id}`;
    await auditBy(tx, actor, 'note', 'fi_landing', id, { net });
    return { gross: r.gross, perKg: avgPrice(net, l.kg) };
  });
}

export async function cost(actor: Actor, input: Record<string, unknown>) {
  const kind = str(input, 'kind') as CostKind; if (!(kind in COSTS)) throw new ValidationError('Välj typ av kostnad');
  const description = str(input, 'description', { max: 200 }) || COSTS[kind][0]; const gross = amt(input, 'gross', 'beloppet inklusive moms'); const d = past(input, 'day', 'Datum'); const bank = bankOf(input);
  return sql.begin(async (tx) => {
    const r = costLines(kind, gross, bank);
    const [ins] = await tx<{ id: number }[]>`INSERT INTO fi_costs (company_id, kind, description, gross, net, day) VALUES (${actor.companyId}, ${kind}, ${description}, ${gross}, ${r.net}, ${d}) RETURNING id`;
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `${COSTS[kind][0]}: ${description}`, lines: fromSigned(r.lines), sourceType: 'fish_cost', sourceId: ins.id });
    await tx`UPDATE fi_costs SET voucher_id = ${v.id} WHERE id = ${ins.id}`;
    await auditBy(tx, actor, 'cost', 'fi_cost', ins.id, { kind, gross });
    return r;
  });
}

/** Att göra: landningar utan avräkningsnota efter en vecka */
export async function todoCount(companyId: number) {
  const [r] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM fi_landings WHERE company_id = ${companyId} AND note_on IS NULL AND day < ${addDays(today(), -NOTE_DAYS)}`;
  return r.n;
}
