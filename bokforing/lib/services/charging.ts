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
import { ACCOUNTS, directLines, earnedThrough, electricityLines, grantLines, investLines, parseKwh, perKwh, prevMonth, recognizeLines, roamingLines, subscriptionLines } from '@/lib/charging';

const NAMES: Record<number, string> = { [ACCOUNTS.direct]: 'Laddning direktbetald, 25 % moms', [ACCOUNTS.roaming]: 'Laddning via roamingoperatörer, 25 % moms', [ACCOUNTS.subscription]: 'Laddabonnemang, 25 % moms',
  [ACCOUNTS.deferred]: 'Förutbetalda laddabonnemang', [ACCOUNTS.electricity]: 'Inköp el för laddning', [ACCOUNTS.fee]: 'Avgifter roamingoperatörer', [ACCOUNTS.asset]: 'Inventarier och verktyg (laddpunkter)',
  [ACCOUNTS.vat25]: 'Utgående moms 25 %', [ACCOUNTS.inVat]: 'Ingående moms', [ACCOUNTS.receivable]: 'Kundfordringar' };
const ensure = async (tx: Tx, companyId: number, lines: { account: number }[]) => { for (const l of lines) if (NAMES[l.account]) await tx`INSERT INTO accounts (company_id, number, name) VALUES (${companyId}, ${l.account}, ${NAMES[l.account]}) ON CONFLICT DO NOTHING`; };
const bankOf = (input: Record<string, unknown>) => { const b = int(input, 'bank_account', 'Bankkonto'); if (b < 1900 || b > 1999) throw new ValidationError('Välj ett bankkonto (19xx)'); return b; };
const amt = (input: Record<string, unknown>, k: string, label: string, required = true) => { const s = str(input, k); if (!s) { if (required) throw new ValidationError(`Ange ${label}`); return 0; } const a = parseAmount(s); if (a == null || a < 0 || (required && a === 0)) throw new ValidationError(`Ogiltigt belopp: ${label}`); return a; };
const past = (input: Record<string, unknown>, k: string, label: string) => { const d = date(input, k, label); if (d > today()) throw new ValidationError('Datum framåt i tiden'); return d; };
const ym = (d: string) => d.slice(0, 7);
const kwhOf = (input: Record<string, unknown>) => { const k = parseKwh(str(input, 'kwh')); if (!k) throw new ValidationError('Ange kWh'); return k; };
const monthOf = (input: Record<string, unknown>, k = 'month') => { const m = str(input, k, { required: true, label: 'Månad', max: 7 }); if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(m)) throw new ValidationError('Ange månaden som ÅÅÅÅ-MM'); return m; };
type Sub = { id: number; customer: string; starts_on: string; net: number; recognized: number };

export async function overview(companyId: number) {
  const t = today(), last = prevMonth(t);
  const [points, sums, entries, subs] = await Promise.all([
    sql<{ id: number; name: string; location: string; invested: number; grant_amount: number }[]>`SELECT id, name, location, invested::float8 AS invested, grant_amount::float8 AS grant_amount FROM ev_points WHERE company_id = ${companyId} ORDER BY name`,
    sql<{ point_id: number; kind: string; kwh: number; net: number }[]>`SELECT point_id, kind, coalesce(sum(kwh),0)::float8 AS kwh,
      sum(CASE WHEN kind IN ('direct','roaming') THEN round(amount * 0.8) WHEN kind = 'electricity' THEN round(amount * 0.8) ELSE 0 END)::float8 AS net
      FROM ev_entries WHERE company_id = ${companyId} AND day >= ${`${t.slice(0, 4)}-01-01`} AND kind IN ('direct','roaming','electricity') GROUP BY point_id, kind`,
    sql<{ id: number; point: string; kind: string; operator: string | null; period: string | null; kwh: number | null; amount: number; fee: number; day: string }[]>`SELECT e.id, p.name AS point, e.kind, e.operator, e.period, e.kwh::float8 AS kwh,
      e.amount::float8 AS amount, e.fee::float8 AS fee, to_char(e.day,'YYYY-MM-DD') AS day FROM ev_entries e JOIN ev_points p ON p.id = e.point_id WHERE e.company_id = ${companyId} ORDER BY e.day DESC, e.id DESC LIMIT 40`,
    sql<Sub[]>`SELECT id, customer, to_char(starts_on,'YYYY-MM-DD') AS starts_on, net::float8 AS net, recognized::float8 AS recognized FROM ev_subscriptions WHERE company_id = ${companyId} ORDER BY (recognized < net) DESC, starts_on DESC LIMIT 100`,
  ]);
  const by = (p: number, k: string) => sums.find((s) => s.point_id === p && s.kind === k);
  return { last, entries,
    points: points.map((p) => { const sold = (by(p.id, 'direct')?.kwh ?? 0) + (by(p.id, 'roaming')?.kwh ?? 0), revenue = (by(p.id, 'direct')?.net ?? 0) + (by(p.id, 'roaming')?.net ?? 0);
      const bought = by(p.id, 'electricity')?.kwh ?? 0, cost = by(p.id, 'electricity')?.net ?? 0;
      return { ...p, sold, revenue, bought, cost, margin: revenue - cost, pricePerKwh: perKwh(revenue, sold), costPerKwh: perKwh(cost, bought), book: p.invested - p.grant_amount }; }),
    subs: subs.map((s) => ({ ...s, pending: Math.max(0, earnedThrough(s.net, s.starts_on, last) - s.recognized) })) };
}

export async function addPoint(actor: Actor, input: Record<string, unknown>) {
  const name = str(input, 'name', { required: true, label: 'Laddpunkt', max: 100 }); const location = str(input, 'location', { label: 'Plats', max: 200 });
  const [ins] = await sql<{ id: number }[]>`INSERT INTO ev_points (company_id, name, location) VALUES (${actor.companyId}, ${name}, ${location}) ON CONFLICT (company_id, name) DO NOTHING RETURNING id`;
  if (!ins) throw new ConflictError(`Det finns redan en laddpunkt som heter ${name}`);
  await auditBy(sql, actor, 'add_point', 'ev_point', ins.id, {});
  return name;
}

type Kind = 'direct' | 'roaming' | 'electricity' | 'invest' | 'grant';
/** Händelse på en laddpunkt: direktförsäljning, roamingavräkning, elinköp, investering eller bidrag */
export async function entry(actor: Actor, id: number, input: Record<string, unknown>) {
  const kind = str(input, 'kind') as Kind; if (!['direct', 'roaming', 'electricity', 'invest', 'grant'].includes(kind)) throw new ValidationError('Välj typ');
  const amount = amt(input, 'amount', 'beloppet inklusive moms'); const d = past(input, 'day', 'Datum'); const bank = bankOf(input);
  const kwh = kind === 'direct' || kind === 'roaming' || kind === 'electricity' ? kwhOf(input) : null;
  const operator = kind === 'roaming' ? str(input, 'operator', { required: true, label: 'Operatör', max: 100 }) : null; const period = kind === 'roaming' ? monthOf(input, 'period') : null;
  const fee = kind === 'roaming' ? amt(input, 'fee', 'operatörens avgift', false) : 0; if (fee > amount) throw new ValidationError('Avgiften är större än försäljningen');
  if (period && period >= ym(today())) throw new ValidationError('Roaming avräknas för avslutade månader');
  return sql.begin(async (tx) => {
    const [p] = await tx<{ name: string; invested: number; grant_amount: number }[]>`SELECT name, invested::float8 AS invested, grant_amount::float8 AS grant_amount FROM ev_points WHERE id = ${id} AND company_id = ${actor.companyId} FOR UPDATE`;
    if (!p) throw new NotFoundError('Laddpunkten finns inte');
    let lines; let desc; let vat = 0; let net = 0;
    if (kind === 'direct') { const r = directLines(amount, bank); lines = r.lines; vat = r.vat; desc = `Laddning ${p.name}: ${String(kwh).replace(".", ",")} kWh`; }
    else if (kind === 'roaming') { const r = roamingLines(amount, fee, bank); lines = r.lines; vat = r.vat; desc = `Roaming ${operator} ${period} ${p.name}: ${String(kwh).replace(".", ",")} kWh`; }
    else if (kind === 'electricity') { const r = electricityLines(amount, bank); lines = r.lines; desc = `El till ${p.name}: ${String(kwh).replace(".", ",")} kWh`; }
    else if (kind === 'invest') { const r = investLines(amount, bank); lines = r.lines; net = r.net; desc = `Investering laddpunkt ${p.name}`; }
    else { if (amount > p.invested - p.grant_amount) throw new ConflictError('Bidraget är större än laddpunktens kvarvarande anskaffningsvärde'); lines = grantLines(amount, bank); net = amount; desc = `Investeringsbidrag ${p.name} (minskar anskaffningsvärdet)`; }
    const [ins] = await tx<{ id: number }[]>`INSERT INTO ev_entries (company_id, point_id, kind, operator, period, kwh, amount, fee, day) VALUES (${actor.companyId}, ${id}, ${kind}, ${operator}, ${period}, ${kwh}, ${amount}, ${fee}, ${d})
      ON CONFLICT (point_id, operator, period) WHERE kind = 'roaming' DO NOTHING RETURNING id`;
    if (!ins) throw new ConflictError(`Roaming från ${operator} för ${period} är redan avräknad för ${p.name}`);
    await ensure(tx, actor.companyId, lines);
    const v = await createVoucher(tx, { actor, date: d, description: desc, lines: fromSigned(lines), sourceType: `charging_${kind}`, sourceId: ins.id });
    await tx`UPDATE ev_entries SET voucher_id = ${v.id} WHERE id = ${ins.id}`;
    if (kind === 'invest') await tx`UPDATE ev_points SET invested = invested + ${net} WHERE id = ${id}`;
    if (kind === 'grant') await tx`UPDATE ev_points SET grant_amount = grant_amount + ${net} WHERE id = ${id}`;
    await auditBy(tx, actor, kind, 'ev_point', id, { amount, kwh, fee });
    return { kind, vat };
  });
}

export async function subscribe(actor: Actor, input: Record<string, unknown>) {
  const customer = str(input, 'customer', { required: true, label: 'Kund', max: 200 }); const gross = amt(input, 'gross', 'årsavgiften inklusive moms'); const d = past(input, 'starts_on', 'Start');
  return sql.begin(async (tx) => {
    const r = subscriptionLines(gross);
    const [ins] = await tx<{ id: number }[]>`INSERT INTO ev_subscriptions (company_id, customer, starts_on, net) VALUES (${actor.companyId}, ${customer}, ${d}, ${r.net}) RETURNING id`;
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `Laddabonnemang 12 månader: ${customer}`, lines: fromSigned(r.lines), sourceType: 'charging_subscription', sourceId: ins.id });
    await tx`UPDATE ev_subscriptions SET voucher_id = ${v.id} WHERE id = ${ins.id}`;
    await auditBy(tx, actor, 'subscribe', 'ev_subscription', ins.id, { gross });
    return r.vat;
  });
}

export async function recognize(actor: Actor, input: Record<string, unknown>) {
  const month = monthOf(input); if (month >= ym(today())) throw new ValidationError('Månaden är inte avslutad');
  return sql.begin(async (tx) => {
    const subs = await tx<Sub[]>`SELECT id, customer, to_char(starts_on,'YYYY-MM-DD') AS starts_on, net::float8 AS net, recognized::float8 AS recognized FROM ev_subscriptions
      WHERE company_id = ${actor.companyId} AND recognized < net ORDER BY id FOR UPDATE`;
    let total = 0;
    for (const s of subs) {
      const amount = earnedThrough(s.net, s.starts_on, month) - s.recognized; if (amount <= 0) continue;
      const l = recognizeLines(amount); await ensure(tx, actor.companyId, l);
      await createVoucher(tx, { actor, date: monthEndOf(month), description: `Laddabonnemang ${s.customer} intäktsfört t.o.m. ${month}`, lines: fromSigned(l), sourceType: 'charging_recognition', sourceId: s.id });
      await tx`UPDATE ev_subscriptions SET recognized = recognized + ${amount} WHERE id = ${s.id}`; total += amount;
    }
    if (!total) throw new ConflictError(`Inget att intäktsföra t.o.m. ${month}`);
    await auditBy(tx, actor, 'recognize', 'ev_subscription', null, { month, total });
    return total;
  });
}

/** Att göra: abonnemang med intjänat t.o.m. förra månaden som inte intäktsförts */
export async function todoCount(companyId: number) {
  const last = prevMonth(today());
  const subs = await sql<Sub[]>`SELECT id, customer, to_char(starts_on,'YYYY-MM-DD') AS starts_on, net::float8 AS net, recognized::float8 AS recognized FROM ev_subscriptions WHERE company_id = ${companyId} AND recognized < net`;
  return subs.filter((s) => earnedThrough(s.net, s.starts_on, last) > s.recognized).length;
}
