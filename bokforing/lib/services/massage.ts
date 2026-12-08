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
import { ACCOUNTS, TREATMENTS, type Treatment, cardLines, clipValue, expiresOn, recognizeLines, settleLines, treatmentLines } from '@/lib/massage';

const NAMES: Record<number, string> = { [ACCOUNTS.treatments]: 'Massage och behandlingar, 25 % moms', [ACCOUNTS.deferred]: 'Sålda klippkort (ej utnyttjade)', [ACCOUNTS.portal]: 'Fordran friskvårdsportaler',
  [ACCOUNTS.fee]: 'Avgifter friskvårdsportaler', [ACCOUNTS.vat25]: 'Utgående moms 25 %', [ACCOUNTS.inVat]: 'Ingående moms' };
const ensure = async (tx: Tx, companyId: number, lines: { account: number }[]) => { for (const l of lines) if (NAMES[l.account]) await tx`INSERT INTO accounts (company_id, number, name) VALUES (${companyId}, ${l.account}, ${NAMES[l.account]}) ON CONFLICT DO NOTHING`; };
const bankOf = (input: Record<string, unknown>) => { const b = int(input, 'bank_account', 'Bankkonto'); if (b < 1900 || b > 1999) throw new ValidationError('Välj ett bankkonto (19xx)'); return b; };
const amt = (input: Record<string, unknown>, k: string, label: string, required = true) => { const s = str(input, k); if (!s) { if (required) throw new ValidationError(`Ange ${label}`); return 0; } const a = parseAmount(s); if (a == null || a < 0 || (required && a === 0)) throw new ValidationError(`Ogiltigt belopp: ${label}`); return a; };
const past = (input: Record<string, unknown>, k: string, label: string) => { const d = date(input, k, label); if (d > today()) throw new ValidationError('Datum framåt i tiden'); return d; };
type Card = { id: number; customer: string; treatment: Treatment; portal: string | null; clips: number; used: number; gross: number; net: number; recognized: number; sold_on: string; expired_on: string | null };
const CCOLS = sql`id, customer, treatment, portal, clips, used, gross::float8 AS gross, net::float8 AS net, recognized::float8 AS recognized, to_char(sold_on,'YYYY-MM-DD') AS sold_on, to_char(expired_on,'YYYY-MM-DD') AS expired_on`;
const treatmentOf = (input: Record<string, unknown>) => { const t = str(input, 'treatment') as Treatment; if (!(t in TREATMENTS)) throw new ValidationError('Välj behandling'); return t; };
/** Portal eller direktbetalning; portal kräver behandling som räknas som friskvård */
const portalOf = (input: Record<string, unknown>, t: Treatment) => {
  const p = str(input, 'portal', { label: 'Friskvårdsportal', max: 100 }) || null;
  if (p && !TREATMENTS[t].wellness) throw new ValidationError(`${TREATMENTS[t].label.replace(/ \(.*\)$/, '')} räknas inte som skattefri friskvård och kan inte betalas via friskvårdsportal`);
  return p;
};
async function balances(db: Tx | typeof sql, companyId: number) {
  return db<{ portal: string; open: number }[]>`SELECT portal, sum(amount)::float8 AS open FROM (
    SELECT portal, gross AS amount FROM ms_treatments WHERE company_id = ${companyId} AND portal IS NOT NULL
    UNION ALL SELECT portal, gross FROM ms_cards WHERE company_id = ${companyId} AND portal IS NOT NULL
    UNION ALL SELECT portal, -gross FROM ms_settlements WHERE company_id = ${companyId}) x GROUP BY portal HAVING sum(amount) <> 0 ORDER BY portal`;
}

export async function overview(companyId: number) {
  const t = today();
  const [treatments, cards, settlements, open] = await Promise.all([
    sql<{ id: number; customer: string; treatment: Treatment; portal: string | null; gross: number; day: string }[]>`SELECT id, customer, treatment, portal, gross::float8 AS gross, to_char(day,'YYYY-MM-DD') AS day FROM ms_treatments
      WHERE company_id = ${companyId} ORDER BY day DESC, id DESC LIMIT 40`,
    sql<Card[]>`SELECT ${CCOLS} FROM ms_cards WHERE company_id = ${companyId} AND (expired_on IS NULL AND used < clips OR sold_on >= ${addDays(t, -60)}) ORDER BY sold_on DESC, id DESC LIMIT 100`,
    sql<{ id: number; portal: string; gross: number; fee: number; day: string }[]>`SELECT id, portal, gross::float8 AS gross, fee::float8 AS fee, to_char(day,'YYYY-MM-DD') AS day FROM ms_settlements WHERE company_id = ${companyId} ORDER BY day DESC LIMIT 20`,
    balances(sql, companyId),
  ]);
  return { treatments, settlements, open, cards: cards.map((c) => ({ ...c, expires: expiresOn(c.sold_on), overdue: !c.expired_on && c.used < c.clips && expiresOn(c.sold_on) < t })) };
}

export async function treat(actor: Actor, input: Record<string, unknown>) {
  const customer = str(input, 'customer', { required: true, label: 'Kund', max: 200 }); const t = treatmentOf(input); const portal = portalOf(input, t);
  const gross = amt(input, 'gross', 'priset inklusive moms'); const d = past(input, 'day', 'Datum'); const bank = portal ? 1930 : bankOf(input);
  return sql.begin(async (tx) => {
    const r = treatmentLines(gross, !!portal, bank);
    const [ins] = await tx<{ id: number }[]>`INSERT INTO ms_treatments (company_id, customer, treatment, portal, gross, day) VALUES (${actor.companyId}, ${customer}, ${t}, ${portal}, ${gross}, ${d}) RETURNING id`;
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `${TREATMENTS[t].label}: ${customer}${portal ? ` via ${portal}` : ''}`, lines: fromSigned(r.lines), sourceType: 'massage_treatment', sourceId: ins.id });
    await tx`UPDATE ms_treatments SET voucher_id = ${v.id} WHERE id = ${ins.id}`;
    await auditBy(tx, actor, 'treat', 'ms_treatment', ins.id, { gross, portal });
    return r.vat;
  });
}

/** Klippkort: momsen redovisas vid försäljningen, nettot intäktsförs per klipp */
export async function sellCard(actor: Actor, input: Record<string, unknown>) {
  const customer = str(input, 'customer', { required: true, label: 'Kund', max: 200 }); const t = treatmentOf(input); const portal = portalOf(input, t);
  const clips = int(input, 'clips', 'Antal klipp'); if (clips < 2 || clips > 100) throw new ValidationError('Ange antal klipp (2–100)');
  const gross = amt(input, 'gross', 'priset inklusive moms'); const d = past(input, 'sold_on', 'Såld'); const bank = portal ? 1930 : bankOf(input);
  return sql.begin(async (tx) => {
    const r = cardLines(gross, !!portal, bank);
    const [ins] = await tx<{ id: number }[]>`INSERT INTO ms_cards (company_id, customer, treatment, portal, clips, gross, net, sold_on) VALUES (${actor.companyId}, ${customer}, ${t}, ${portal}, ${clips}, ${gross}, ${r.net}, ${d}) RETURNING id`;
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `Klippkort ${clips} × ${TREATMENTS[t].label.toLowerCase()}: ${customer}${portal ? ` via ${portal}` : ''}`, lines: fromSigned(r.lines), sourceType: 'massage_card', sourceId: ins.id });
    await tx`UPDATE ms_cards SET voucher_id = ${v.id} WHERE id = ${ins.id}`;
    await auditBy(tx, actor, 'sell_card', 'ms_card', ins.id, { clips, gross });
    return r.vat;
  });
}

export async function useClip(actor: Actor, id: number, input: Record<string, unknown>) {
  const d = past(input, 'date', 'Datum');
  return sql.begin(async (tx) => {
    const [c] = await tx<Card[]>`SELECT ${CCOLS} FROM ms_cards WHERE id = ${id} AND company_id = ${actor.companyId} FOR UPDATE`;
    if (!c) throw new NotFoundError('Klippkortet finns inte'); if (c.expired_on || c.used >= c.clips) throw new ConflictError('Klippkortet är förbrukat eller har gått ut');
    if (d < c.sold_on) throw new ValidationError('Klipp före försäljningen'); if (d > expiresOn(c.sold_on)) throw new ConflictError(`Klippkortet gick ut ${expiresOn(c.sold_on)}`);
    const value = clipValue(c.net, c.clips, c.used); const l = recognizeLines(value); await ensure(tx, actor.companyId, l);
    await createVoucher(tx, { actor, date: d, description: `Klipp ${c.used + 1} av ${c.clips}: ${c.customer}`, lines: fromSigned(l), sourceType: 'massage_clip', sourceId: id });
    await tx`UPDATE ms_cards SET used = used + 1, recognized = recognized + ${value} WHERE id = ${id}`;
    await auditBy(tx, actor, 'clip', 'ms_card', id, { value });
    return c.clips - c.used - 1;
  });
}

/** Utgånget klippkort: resten intäktsförs */
export async function expire(actor: Actor, id: number) {
  return sql.begin(async (tx) => {
    const [c] = await tx<Card[]>`SELECT ${CCOLS} FROM ms_cards WHERE id = ${id} AND company_id = ${actor.companyId} FOR UPDATE`;
    if (!c) throw new NotFoundError('Klippkortet finns inte'); if (c.expired_on || c.used >= c.clips) throw new ConflictError('Klippkortet är redan avslutat');
    const ends = expiresOn(c.sold_on); if (ends >= today()) throw new ConflictError(`Klippkortet gäller till ${ends}`);
    const rest = c.net - c.recognized; const l = recognizeLines(rest);
    if (l.length) { await ensure(tx, actor.companyId, l); await createVoucher(tx, { actor, date: ends, description: `Utgånget klippkort: ${c.customer} (${c.clips - c.used} klipp outnyttjade)`, lines: fromSigned(l), sourceType: 'massage_expiry', sourceId: id }); }
    await tx`UPDATE ms_cards SET expired_on = ${ends}, recognized = net WHERE id = ${id}`;
    await auditBy(tx, actor, 'expire', 'ms_card', id, { rest });
    return rest;
  });
}

/** Utbetalning från friskvårdsportal: högst det som är sålt via portalen och inte avräknat */
export async function settle(actor: Actor, input: Record<string, unknown>) {
  const portal = str(input, 'portal', { required: true, label: 'Friskvårdsportal', max: 100 }); const gross = amt(input, 'gross', 'det avräknade beloppet'); const fee = amt(input, 'fee', 'portalens avgift', false);
  if (fee > gross) throw new ValidationError('Avgiften är större än det avräknade beloppet'); const d = past(input, 'day', 'Utbetald'); const bank = bankOf(input);
  return sql.begin(async (tx) => {
    await tx`SELECT pg_advisory_xact_lock(hashtext(${'massage_portal:' + actor.companyId}))`;
    const open = (await balances(tx, actor.companyId)).find((b) => b.portal === portal)?.open ?? 0;
    if (gross > open) throw new ConflictError(`Det finns bara ${(open / 100).toFixed(2).replace('.', ',')} kr att avräkna mot ${portal}`);
    const r = settleLines(gross, fee, bank);
    const [ins] = await tx<{ id: number }[]>`INSERT INTO ms_settlements (company_id, portal, gross, fee, day) VALUES (${actor.companyId}, ${portal}, ${gross}, ${fee}, ${d}) RETURNING id`;
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `Avräkning ${portal}`, lines: fromSigned(r.lines), sourceType: 'massage_settlement', sourceId: ins.id });
    await tx`UPDATE ms_settlements SET voucher_id = ${v.id} WHERE id = ${ins.id}`;
    await auditBy(tx, actor, 'settle', 'ms_settlement', ins.id, { gross, fee });
    return r.payout;
  });
}

/** Att göra: klippkort som gått ut med outnyttjade klipp */
export async function todoCount(companyId: number) {
  const cards = await sql<{ sold_on: string }[]>`SELECT to_char(sold_on,'YYYY-MM-DD') AS sold_on FROM ms_cards WHERE company_id = ${companyId} AND expired_on IS NULL AND used < clips`;
  const t = today(); return cards.filter((c) => expiresOn(c.sold_on) < t).length;
}
