import 'server-only';
import { sql, type Tx } from '@/lib/db';
import { ConflictError, ValidationError } from '@/lib/errors';
import { auditBy } from '@/lib/server/audit';
import { createVoucher } from '@/lib/server/ledger';
import { fromSigned } from '@/lib/ledger-lines';
import { parseAmount } from '@/lib/money';
import { today } from '@/lib/format';
import { date, int, str } from './input';
import type { Actor } from './actor';
import { ACCOUNTS, agentLines, dayLines, monthEnd, pantLines, prevMonth } from '@/lib/grocery';

const NAMES: Record<number, string> = { [ACCOUNTS.food]: 'Livsmedel, 12 % moms', [ACCOUNTS.other]: 'Övriga varor, 25 % moms', [ACCOUNTS.spelCommission]: 'Ombudsprovision spel (momsfri)', [ACCOUNTS.parcelCommission]: 'Ombudsprovision paket, 25 % moms',
  [ACCOUNTS.pantDebt]: 'Skuld till pantsystemet', [ACCOUNTS.pantReceivable]: 'Fordran på pantsystemet', [ACCOUNTS.stakesDebt]: 'Skuld till spelombudsgivare', [ACCOUNTS.vat12]: 'Utgående moms 12 %', [ACCOUNTS.vat25]: 'Utgående moms 25 %' };
const ensure = async (tx: Tx, companyId: number, lines: { account: number }[]) => { for (const l of lines) if (NAMES[l.account]) await tx`INSERT INTO accounts (company_id, number, name) VALUES (${companyId}, ${l.account}, ${NAMES[l.account]}) ON CONFLICT DO NOTHING`; };
const bankOf = (input: Record<string, unknown>) => { const b = int(input, 'bank_account', 'Bankkonto'); if (b < 1900 || b > 1999) throw new ValidationError('Välj ett bankkonto (19xx)'); return b; };
const amt = (input: Record<string, unknown>, k: string, label: string, required = true) => { const s = str(input, k); if (!s) { if (required) throw new ValidationError(`Ange ${label}`); return 0; } const a = parseAmount(s); if (a == null || a < 0 || (required && a === 0)) throw new ValidationError(`Ogiltigt belopp: ${label}`); return a; };
const past = (input: Record<string, unknown>, k: string, label: string) => { const d = date(input, k, label); if (d > today()) throw new ValidationError('Datum framåt i tiden'); return d; };

const isPeriod = (p: string) => /^\d{4}-(0[1-9]|1[0-2])$/.test(p);
type Day = { day: string; food: number; other: number; pant_in: number; pant_out: number; stakes: number; payouts: number };

export async function overview(companyId: number, month: string) {
  const [days, settlements] = await Promise.all([
    sql<Day[]>`SELECT to_char(day,'YYYY-MM-DD') AS day, food::float8 AS food, other::float8 AS other, pant_in::float8 AS pant_in, pant_out::float8 AS pant_out, stakes::float8 AS stakes, payouts::float8 AS payouts FROM grocery_days WHERE company_id = ${companyId} AND to_char(day,'YYYY-MM') = ${month} ORDER BY day`,
    sql<{ kind: 'pant' | 'agent'; period: string; amount_in: number; amount_out: number; commission: number; parcel: number }[]>`SELECT kind, period, amount_in::float8 AS amount_in, amount_out::float8 AS amount_out, commission::float8 AS commission, parcel::float8 AS parcel FROM grocery_settlements WHERE company_id = ${companyId} AND period = ${month}`,
  ]);
  const sum = (k: keyof Day) => days.reduce((s, d) => s + (d[k] as number), 0);
  return { days, totals: { food: sum('food'), other: sum('other'), pantIn: sum('pant_in'), pantOut: sum('pant_out'), stakes: sum('stakes'), payouts: sum('payouts') },
    pant: settlements.find((s) => s.kind === 'pant') ?? null, agent: settlements.find((s) => s.kind === 'agent') ?? null, ended: month < today().slice(0, 7) };
}

const settled = async (tx: Tx, companyId: number, period: string) => (await tx<{ kind: string }[]>`SELECT kind FROM grocery_settlements WHERE company_id = ${companyId} AND period = ${period}`).map((r) => r.kind);
const monthLock = (tx: Tx, companyId: number, period: string) => tx`SELECT pg_advisory_xact_lock(hashtext(${`grocery:${companyId}:${period}`}))`;

export async function bookDay(actor: Actor, input: Record<string, unknown>) {
  const d = past(input, 'day', 'Datum');
  const o = { food: amt(input, 'food', 'livsmedel', false), other: amt(input, 'other', 'övrigt', false), pantIn: amt(input, 'pant_in', 'inbetald pant', false), pantOut: amt(input, 'pant_out', 'utbetald pant', false),
    stakes: amt(input, 'stakes', 'spelinsatser', false), payouts: amt(input, 'payouts', 'vinstutbetalningar', false) };
  if (!Object.values(o).some((v) => v > 0)) throw new ValidationError('Ange dagens försäljning');
  const bank = bankOf(input);
  return sql.begin(async (tx) => {
    await monthLock(tx, actor.companyId, d.slice(0, 7));
    const s = await settled(tx, actor.companyId, d.slice(0, 7));
    if ((o.pantIn || o.pantOut) && s.includes('pant')) throw new ConflictError('Panten för månaden är redan avräknad');
    if ((o.stakes || o.payouts) && s.includes('agent')) throw new ConflictError('Ombudsredovisningen för månaden är redan gjord');
    const ins = await tx<{ id: number }[]>`INSERT INTO grocery_days (company_id, day, food, other, pant_in, pant_out, stakes, payouts) VALUES (${actor.companyId}, ${d}, ${o.food}, ${o.other}, ${o.pantIn}, ${o.pantOut}, ${o.stakes}, ${o.payouts})
      ON CONFLICT (company_id, day) DO NOTHING RETURNING id`;
    if (!ins.length) throw new ConflictError('Dagen är redan bokförd');
    const r = dayLines({ ...o, bank });
    if (!r.lines.length) throw new ValidationError('Dagen har inga belopp att bokföra');
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `Dagskassa ${d}`, lines: fromSigned(r.lines), sourceType: 'grocery_day', sourceId: ins[0].id });
    await tx`UPDATE grocery_days SET voucher_id = ${v.id} WHERE id = ${ins[0].id}`;
    await auditBy(tx, actor, 'create', 'grocery_day', ins[0].id, { cash: r.cash });
    return r;
  });
}

/** Månadsavräkning av pant eller ombudsspel (avslutad månad) */
export async function settle(actor: Actor, input: Record<string, unknown>) {
  const kind = str(input, 'kind');
  if (kind !== 'pant' && kind !== 'agent') throw new ValidationError('Välj avräkning');
  const period = str(input, 'period');
  if (!isPeriod(period)) throw new ValidationError('Ange månad (ÅÅÅÅ-MM)');
  if (period >= today().slice(0, 7)) throw new ValidationError('Månaden är inte slut än');
  const commission = kind === 'agent' ? amt(input, 'commission', 'spelprovision', false) : 0;
  const parcel = kind === 'agent' ? amt(input, 'parcel', 'paketprovision', false) : 0;
  const bank = bankOf(input);
  return sql.begin(async (tx) => {
    await monthLock(tx, actor.companyId, period);
    const [t] = await tx<{ pant_in: number; pant_out: number; stakes: number; payouts: number }[]>`SELECT coalesce(sum(pant_in),0)::float8 AS pant_in, coalesce(sum(pant_out),0)::float8 AS pant_out, coalesce(sum(stakes),0)::float8 AS stakes, coalesce(sum(payouts),0)::float8 AS payouts
      FROM grocery_days WHERE company_id = ${actor.companyId} AND to_char(day,'YYYY-MM') = ${period}`;
    const amountIn = kind === 'pant' ? t.pant_in : t.stakes, amountOut = kind === 'pant' ? t.pant_out : t.payouts;
    if (!amountIn && !amountOut && !commission && !parcel) throw new ValidationError('Inget att avräkna för månaden');
    const ins = await tx<{ id: number }[]>`INSERT INTO grocery_settlements (company_id, kind, period, amount_in, amount_out, commission, parcel) VALUES (${actor.companyId}, ${kind}, ${period}, ${amountIn}, ${amountOut}, ${commission}, ${parcel})
      ON CONFLICT (company_id, kind, period) DO NOTHING RETURNING id`;
    if (!ins.length) throw new ConflictError('Månaden är redan avräknad');
    const r = kind === 'pant' ? { pay: amountIn - amountOut, lines: pantLines({ pantIn: amountIn, pantOut: amountOut, bank }).lines } : agentLines({ stakes: amountIn, payouts: amountOut, commission, parcel, bank });
    if (r.lines.length) {
      await ensure(tx, actor.companyId, r.lines);
      const v = await createVoucher(tx, { actor, date: monthEnd(period), description: `${kind === 'pant' ? 'Pantavräkning' : 'Ombudsredovisning spel och paket'} ${period}`, lines: fromSigned(r.lines), sourceType: 'grocery_settlement', sourceId: ins[0].id });
      await tx`UPDATE grocery_settlements SET voucher_id = ${v.id} WHERE id = ${ins[0].id}`;
    }
    await auditBy(tx, actor, 'settle', 'grocery', ins[0].id, { kind, period, pay: r.pay });
    return r.pay;
  });
}

/** Att göra: förra månadens pant- eller ombudsavräkning saknas */
export async function todoCount(companyId: number) {
  const p = prevMonth(today());
  const [r] = await sql<{ n: number }[]>`SELECT
    ((EXISTS (SELECT 1 FROM grocery_days WHERE company_id = ${companyId} AND to_char(day,'YYYY-MM') = ${p} AND (pant_in > 0 OR pant_out > 0)) AND NOT EXISTS (SELECT 1 FROM grocery_settlements WHERE company_id = ${companyId} AND kind = 'pant' AND period = ${p}))::int
    + (EXISTS (SELECT 1 FROM grocery_days WHERE company_id = ${companyId} AND to_char(day,'YYYY-MM') = ${p} AND (stakes > 0 OR payouts > 0)) AND NOT EXISTS (SELECT 1 FROM grocery_settlements WHERE company_id = ${companyId} AND kind = 'agent' AND period = ${p}))::int) AS n`;
  return r.n;
}
