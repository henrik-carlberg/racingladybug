import 'server-only';
import { sql, type Tx } from '@/lib/db';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors';
import { auditBy } from '@/lib/server/audit';
import { createVoucher } from '@/lib/server/ledger';
import { fromSigned } from '@/lib/ledger-lines';
import { parseAmount } from '@/lib/money';
import { today } from '@/lib/format';
import { date, int, str } from './input';
import type { Actor } from './actor';
import { ACCOUNTS, closeLines, commissionOf, depositLines, refundLines } from '@/lib/realtor';

const NAMES: Record<number, string> = { [ACCOUNTS.commission]: 'Mäklarprovision, 25 % moms', [ACCOUNTS.ads]: 'Vidarefakturerad marknadsföring, 25 % moms', [ACCOUNTS.vat]: 'Utgående moms 25 %', [ACCOUNTS.receivable]: 'Kundfordringar',
  [ACCOUNTS.clientBank]: 'Klientmedelskonto handpenningar', [ACCOUNTS.clientDebt]: 'Skuld till säljare, handpenningar' };
const ensure = async (tx: Tx, companyId: number, lines: { account: number }[]) => { for (const l of lines) if (NAMES[l.account]) await tx`INSERT INTO accounts (company_id, number, name) VALUES (${companyId}, ${l.account}, ${NAMES[l.account]}) ON CONFLICT DO NOTHING`; };
const bankOf = (input: Record<string, unknown>) => { const b = int(input, 'bank_account', 'Bankkonto'); if (b < 1900 || b > 1999) throw new ValidationError('Välj ett bankkonto (19xx)'); return b; };
const amt = (input: Record<string, unknown>, k: string, label: string, required = true) => { const s = str(input, k); if (!s) { if (required) throw new ValidationError(`Ange ${label}`); return 0; } const a = parseAmount(s); if (a == null || a < 0 || (required && a === 0)) throw new ValidationError(`Ogiltigt belopp: ${label}`); return a; };
const past = (input: Record<string, unknown>, k: string, label: string) => { const d = date(input, k, label); if (d > today()) throw new ValidationError('Datum framåt i tiden'); return d; };

type Listing = { id: number; seller: string; address: string; commission_pct: number | null; commission_fixed: number | null; ads: number; price: number | null; deposit: number; sold_on: string | null; access_on: string | null; closed_on: string | null; cancelled_on: string | null };
const LST = sql`id, seller, address, commission_pct::float8 AS commission_pct, commission_fixed::float8 AS commission_fixed, ads::float8 AS ads, price::float8 AS price, deposit::float8 AS deposit,
  to_char(sold_on,'YYYY-MM-DD') AS sold_on, to_char(access_on,'YYYY-MM-DD') AS access_on, to_char(closed_on,'YYYY-MM-DD') AS closed_on, to_char(cancelled_on,'YYYY-MM-DD') AS cancelled_on`;
const commission = (l: Listing) => commissionOf({ price: l.price ?? 0, pct: l.commission_pct, fixed: l.commission_fixed });

export async function overview(companyId: number) {
  const rows = await sql<Listing[]>`SELECT ${LST} FROM realtor_listings WHERE company_id = ${companyId} ORDER BY (closed_on IS NULL AND cancelled_on IS NULL) DESC, created_at DESC LIMIT 200`;
  const t = today();
  return {
    listings: rows.map((l) => ({ ...l, commission: l.price ? commission(l) : null, open: !l.closed_on && !l.cancelled_on, closable: !!l.sold_on && !l.closed_on && !l.cancelled_on && !!l.access_on && l.access_on <= t, overdue: !!l.sold_on && !l.closed_on && !l.cancelled_on && !!l.access_on && l.access_on < t })),
    clientFunds: rows.filter((l) => !l.closed_on && !l.cancelled_on).reduce((s, l) => s + l.deposit, 0),
  };
}

export async function addListing(actor: Actor, input: Record<string, unknown>) {
  const seller = str(input, 'seller', { required: true, label: 'Säljare', max: 200 }); const address = str(input, 'address', { required: true, label: 'Adress', max: 200 });
  const pctS = str(input, 'commission_pct').replace(',', '.'); const fixedS = str(input, 'commission_fixed');
  if (!!pctS === !!fixedS) throw new ValidationError('Ange antingen provision i procent eller ett fast arvode');
  let pct: number | null = null, fixed: number | null = null;
  if (pctS) { pct = Number(pctS); if (!Number.isFinite(pct) || pct <= 0 || pct > 10) throw new ValidationError('Provisionen ska vara 0–10 %'); }
  else fixed = amt(input, 'commission_fixed', 'det fasta arvodet exklusive moms');
  const ads = amt(input, 'ads', 'marknadsföringen exklusive moms', false);
  const [r] = await sql<{ id: number }[]>`INSERT INTO realtor_listings (company_id, seller, address, commission_pct, commission_fixed, ads) VALUES (${actor.companyId}, ${seller}, ${address}, ${pct}, ${fixed}, ${ads}) RETURNING id`;
  await auditBy(sql, actor, 'create', 'realtor_listing', r.id, { pct, fixed, ads });
}

const lock = async (tx: Tx, actor: Actor, id: number) => {
  const [l] = await tx<Listing[]>`SELECT ${LST} FROM realtor_listings WHERE id = ${id} AND company_id = ${actor.companyId} FOR UPDATE`;
  if (!l) throw new NotFoundError('Uppdraget');
  if (l.closed_on || l.cancelled_on) throw new ConflictError('Uppdraget är avslutat');
  return l;
};

/** Kontrakt skrivet: köpeskilling, tillträdesdag och handpenning till klientmedelskontot */
export async function sell(actor: Actor, id: number, input: Record<string, unknown>) {
  const price = amt(input, 'price', 'köpeskillingen'); const deposit = amt(input, 'deposit', 'handpenningen', false);
  const d = past(input, 'sold_on', 'Kontraktsdag'); const access = date(input, 'access_on', 'Tillträdesdag');
  if (access < d) throw new ValidationError('Tillträdet kan inte vara före kontraktsdagen');
  if (deposit > price) throw new ValidationError('Handpenningen kan inte vara större än köpeskillingen');
  return sql.begin(async (tx) => {
    const l = await lock(tx, actor, id);
    if (l.sold_on) throw new ConflictError('Objektet är redan sålt');
    if (deposit) {
      const lines = depositLines(deposit);
      await ensure(tx, actor.companyId, lines);
      await createVoucher(tx, { actor, date: d, description: `Handpenning till klientmedel: ${l.address}`, lines: fromSigned(lines), sourceType: 'realtor_deposit', sourceId: id });
    }
    await tx`UPDATE realtor_listings SET price = ${price}, deposit = ${deposit}, sold_on = ${d}, access_on = ${access} WHERE id = ${id}`;
    await auditBy(tx, actor, 'sell', 'realtor_listing', id, { price, deposit });
    return commission({ ...l, price });
  });
}

/** Tillträde: provisionsfaktura, handpenningen lämnar klientmedelskontot (ev. kvittad mot fakturan) */
export async function close(actor: Actor, id: number, input: Record<string, unknown>) {
  const d = past(input, 'date', 'Datum'); const setOff = str(input, 'set_off') === 'on' || str(input, 'set_off') === '1'; const bank = bankOf(input);
  return sql.begin(async (tx) => {
    const l = await lock(tx, actor, id);
    if (!l.sold_on || !l.access_on || l.price == null) throw new ValidationError('Objektet är inte sålt');
    if (d < l.access_on) throw new ValidationError('Provisionen faktureras på tillträdesdagen eller senare');
    const r = closeLines({ commission: commission(l), ads: l.ads, deposit: l.deposit, setOff, bank });
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `Mäklarprovision vid tillträde: ${l.address}`, lines: fromSigned(r.lines), sourceType: 'realtor_close', sourceId: id });
    await tx`UPDATE realtor_listings SET closed_on = ${d}, voucher_id = ${v.id} WHERE id = ${id}`;
    await auditBy(tx, actor, 'close', 'realtor_listing', id, { gross: r.gross, offset: r.offset });
    return r;
  });
}

/** Köpet går åter: handpenningen betalas tillbaka från klientmedelskontot */
export async function cancel(actor: Actor, id: number, input: Record<string, unknown>) {
  const d = past(input, 'date', 'Datum');
  return sql.begin(async (tx) => {
    const l = await lock(tx, actor, id);
    if (l.deposit) {
      const lines = refundLines(l.deposit);
      await ensure(tx, actor.companyId, lines);
      await createVoucher(tx, { actor, date: d, description: `Återbetald handpenning: ${l.address}`, lines: fromSigned(lines), sourceType: 'realtor_refund', sourceId: id });
    }
    await tx`UPDATE realtor_listings SET cancelled_on = ${d} WHERE id = ${id}`;
    await auditBy(tx, actor, 'cancel', 'realtor_listing', id, {});
    return l.deposit;
  });
}

/** Att göra: tillträden som passerat utan provisionsfaktura */
export async function todoCount(companyId: number) {
  const [r] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM realtor_listings WHERE company_id = ${companyId} AND sold_on IS NOT NULL AND closed_on IS NULL AND cancelled_on IS NULL AND access_on < ${today()}`;
  return r.n;
}
