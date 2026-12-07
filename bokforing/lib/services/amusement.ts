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
import { ACCOUNTS, CARD_MONTHS, cardLines, cardShare, monthIndex, partySplit, recognizeLines, salesLines } from '@/lib/amusement';

const NAMES: Record<number, string> = { [ACCOUNTS.admission]: 'Entréavgifter, 6 % moms', [ACCOUNTS.food]: 'Mat och fika, 12 % moms', [ACCOUNTS.merch]: 'Varuförsäljning, 25 % moms',
  [ACCOUNTS.deferred]: 'Förutbetalda årskort', [ACCOUNTS.vat6]: 'Utgående moms 6 %', [ACCOUNTS.vat12]: 'Utgående moms 12 %', [ACCOUNTS.vat25]: 'Utgående moms 25 %' };
const ensure = async (tx: Tx, companyId: number, lines: { account: number }[]) => { for (const l of lines) if (NAMES[l.account]) await tx`INSERT INTO accounts (company_id, number, name) VALUES (${companyId}, ${l.account}, ${NAMES[l.account]}) ON CONFLICT DO NOTHING`; };
const bankOf = (input: Record<string, unknown>) => { const b = int(input, 'bank_account', 'Bankkonto'); if (b < 1900 || b > 1999) throw new ValidationError('Välj ett bankkonto (19xx)'); return b; };
const amt = (input: Record<string, unknown>, k: string, label: string, required = true) => { const s = str(input, k); if (!s) { if (required) throw new ValidationError(`Ange ${label}`); return 0; } const a = parseAmount(s); if (a == null || a < 0 || (required && a === 0)) throw new ValidationError(`Ogiltigt belopp: ${label}`); return a; };
const past = (input: Record<string, unknown>, k: string, label: string) => { const d = date(input, k, label); if (d > today()) throw new ValidationError('Datum framåt i tiden'); return d; };
const lastEndedMonth = (t: string) => { const y = Number(t.slice(0, 4)), m = Number(t.slice(5, 7)); return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`; };

type Card = { id: number; holder: string; gross: number; net: number; sold_on: string; done: number; n: number };
const cards = (db: Tx | typeof sql, companyId: number) => db<Card[]>`SELECT c.id, c.holder, c.gross::float8 AS gross, c.net::float8 AS net, to_char(c.sold_on,'YYYY-MM-DD') AS sold_on,
  coalesce((SELECT sum(amount) FROM fun_card_recognitions WHERE card_id = c.id),0)::float8 AS done, (SELECT count(*)::int FROM fun_card_recognitions WHERE card_id = c.id) AS n
  FROM fun_cards c WHERE c.company_id = ${companyId}`;
/** Månader som borde vara intäktsförda till och med senast avslutade månad */
const expected = (c: Card, t: string) => Math.max(0, Math.min(CARD_MONTHS, monthIndex(c.sold_on.slice(0, 7), lastEndedMonth(t)) + 1));

export async function overview(companyId: number) {
  const t = today();
  const [days, parties, all] = await Promise.all([
    sql<{ id: number; day: string; admission: number; food: number; merch: number }[]>`SELECT id, to_char(day,'YYYY-MM-DD') AS day, admission::float8 AS admission, food::float8 AS food, merch::float8 AS merch FROM fun_days WHERE company_id = ${companyId} ORDER BY day DESC LIMIT 31`,
    sql<{ id: number; customer: string; day: string; kids: number; gross: number; admission: number; food: number; merch: number }[]>`SELECT id, customer, to_char(day,'YYYY-MM-DD') AS day, kids, gross::float8 AS gross, admission::float8 AS admission,
      food::float8 AS food, merch::float8 AS merch FROM fun_parties WHERE company_id = ${companyId} ORDER BY day DESC, id DESC LIMIT 50`,
    cards(sql, companyId),
  ]);
  const active = all.filter((c) => c.n < CARD_MONTHS).map((c) => ({ ...c, behind: c.n < expected(c, t) }));
  return { days, parties, cards: active.sort((a, b) => b.sold_on.localeCompare(a.sold_on)), deferred: all.reduce((s, c) => s + c.net - c.done, 0), month: lastEndedMonth(t) };
}

export async function addDay(actor: Actor, input: Record<string, unknown>) {
  const d = past(input, 'day', 'Datum'); const admission = amt(input, 'admission', 'entré', false), food = amt(input, 'food', 'mat', false), merch = amt(input, 'merch', 'varor', false);
  if (admission + food + merch === 0) throw new ValidationError('Ange dagens försäljning'); const bank = bankOf(input);
  return sql.begin(async (tx) => {
    const ins = await tx<{ id: number }[]>`INSERT INTO fun_days (company_id, day, admission, food, merch) VALUES (${actor.companyId}, ${d}, ${admission}, ${food}, ${merch}) ON CONFLICT (company_id, day) DO NOTHING RETURNING id`;
    if (!ins.length) throw new ConflictError('Dagen är redan bokförd');
    const r = salesLines({ admission, food, merch, bank });
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `Dagskassa ${d}`, lines: fromSigned(r.lines), sourceType: 'fun_day', sourceId: ins[0].id });
    await tx`UPDATE fun_days SET voucher_id = ${v.id} WHERE id = ${ins[0].id}`;
    await auditBy(tx, actor, 'create', 'fun_day', ins[0].id, { admission, food, merch });
    return admission + food + merch;
  });
}

export async function addParty(actor: Actor, input: Record<string, unknown>) {
  const customer = str(input, 'customer', { required: true, label: 'Kund', max: 200 }); const d = past(input, 'day', 'Datum');
  const kids = int(input, 'kids', 'Antal barn'); if (kids < 1 || kids > 200) throw new ValidationError('Antal barn ska vara 1–200');
  const price = amt(input, 'price', 'priset per barn inklusive moms');
  const an = amt(input, 'admission_net', 'listpris entré', false), fn = amt(input, 'food_net', 'listpris mat', false), bn = amt(input, 'bag_net', 'listpris kalaspåse', false);
  const bank = bankOf(input);
  return sql.begin(async (tx) => {
    const gross = kids * price, s = partySplit(gross, an, fn, bn);
    const r = salesLines({ ...s, bank });
    const [ins] = await tx<{ id: number }[]>`INSERT INTO fun_parties (company_id, customer, day, kids, gross, admission, food, merch) VALUES (${actor.companyId}, ${customer}, ${d}, ${kids}, ${gross}, ${s.admission}, ${s.food}, ${s.merch}) RETURNING id`;
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `Kalas ${d}: ${customer}`, lines: fromSigned(r.lines), sourceType: 'fun_party', sourceId: ins.id });
    await tx`UPDATE fun_parties SET voucher_id = ${v.id} WHERE id = ${ins.id}`;
    await auditBy(tx, actor, 'create', 'fun_party', ins.id, { kids, gross });
    return { gross, ...s };
  });
}

export async function sellCard(actor: Actor, input: Record<string, unknown>) {
  const holder = str(input, 'holder', { required: true, label: 'Kortinnehavare', max: 200 }); const gross = amt(input, 'gross', 'priset inklusive moms');
  const d = past(input, 'sold_on', 'Försäljningsdag'); const bank = bankOf(input);
  return sql.begin(async (tx) => {
    await tx`SELECT pg_advisory_xact_lock(hashtext(${'fun_cards:' + actor.companyId}))`;
    const [{ n }] = await tx<{ n: number }[]>`SELECT count(*)::int AS n FROM fun_card_recognitions WHERE company_id = ${actor.companyId} AND month >= ${d.slice(0, 7)}`;
    if (n) throw new ConflictError('Årskort är redan intäktsförda för försäljningsmånaden – välj ett senare datum');
    const r = cardLines(gross, bank);
    const [ins] = await tx<{ id: number }[]>`INSERT INTO fun_cards (company_id, holder, gross, net, sold_on) VALUES (${actor.companyId}, ${holder}, ${gross}, ${r.net}, ${d}) RETURNING id`;
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `Årskort: ${holder}`, lines: fromSigned(r.lines), sourceType: 'fun_card', sourceId: ins.id });
    await tx`UPDATE fun_cards SET voucher_id = ${v.id} WHERE id = ${ins.id}`;
    await auditBy(tx, actor, 'create', 'fun_card', ins.id, { gross });
    return r.net;
  });
}

/** Intäktsför en avslutad månad för alla årskort som löper den månaden och inte redan är intäktsförda */
export async function recognizeMonth(actor: Actor, input: Record<string, unknown>) {
  const month = str(input, 'month', { required: true, label: 'Månad' });
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new ValidationError('Månad måste anges som ÅÅÅÅ-MM');
  const end = monthEndOf(month);
  if (end >= today()) throw new ValidationError('Månaden är inte slut än');
  return sql.begin(async (tx) => {
    await tx`SELECT pg_advisory_xact_lock(hashtext(${'fun_cards:' + actor.companyId}))`;
    const all = await cards(tx, actor.companyId);
    let sum = 0, count = 0;
    for (const c of all) {
      const idx = monthIndex(c.sold_on.slice(0, 7), month);
      // Månaderna intäktsförs i ordning: den här månaden är kortets nästa
      if (idx < 0 || idx >= CARD_MONTHS || c.n !== idx) continue;
      const amount = cardShare(c.net, c.done, c.n);
      const ins = await tx<{ id: number }[]>`INSERT INTO fun_card_recognitions (company_id, card_id, month, amount) VALUES (${actor.companyId}, ${c.id}, ${month}, ${amount}) ON CONFLICT (card_id, month) DO NOTHING RETURNING id`;
      if (!ins.length) continue;
      sum += amount; count++;
    }
    if (!count) throw new ConflictError('Inga årskort att intäktsföra för månaden (tidigare månader först)');
    const lines = recognizeLines(sum);
    await ensure(tx, actor.companyId, lines);
    await createVoucher(tx, { actor, date: end, description: `Årskort ${month} (${count} st)`, lines: fromSigned(lines), sourceType: 'fun_card_recognition', sourceId: null });
    await auditBy(tx, actor, 'recognize', 'fun_cards', null, { month, sum, count });
    return { sum, count };
  });
}

/** Att göra: årskort som ligger efter i intäktsföringen */
export async function todoCount(companyId: number) {
  const t = today();
  return (await cards(sql, companyId)).filter((c) => c.n < CARD_MONTHS && c.n < expected(c, t)).length;
}
