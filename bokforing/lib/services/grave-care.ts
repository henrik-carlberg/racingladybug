import 'server-only';
import { sql, type Tx } from '@/lib/db';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors';
import { auditBy } from '@/lib/server/audit';
import { createVoucher } from '@/lib/server/ledger';
import { fromSigned } from '@/lib/ledger-lines';
import { parseAmount } from '@/lib/money';
import { addDays, today } from '@/lib/format';
import type { Actor } from './actor';
import { date, int, optInt, str } from './input';
import { ACCOUNTS, RENEW_DAYS, addYears, cumulative, monthsElapsed, paymentLines, plantingLines, recognitionLines } from '@/lib/grave-care';

const NAMES: Record<number, string> = { [ACCOUNTS.income]: 'Intäkter gravskötselavtal, 25 % moms', [ACCOUNTS.plantings]: 'Försäljning planteringar, 25 % moms', [ACCOUNTS.prepaid]: 'Förutbetalda gravskötselavtal',
  [ACCOUNTS.vat25]: 'Utgående moms 25 %', [ACCOUNTS.receivable]: 'Kundfordringar' };
const ensure = async (tx: Tx, companyId: number, lines: { account: number }[]) => { for (const l of lines) if (NAMES[l.account]) await tx`INSERT INTO accounts (company_id, number, name) VALUES (${companyId}, ${l.account}, ${NAMES[l.account]}) ON CONFLICT DO NOTHING`; };
const bankOf = (input: Record<string, unknown>) => { const b = int(input, 'bank_account', 'Bankkonto'); if (b < 1900 || b > 1999) throw new ValidationError('Välj ett bankkonto (19xx)'); return b; };
const amt = (input: Record<string, unknown>, k: string, label: string, required = true) => { const s = str(input, k); if (!s) { if (required) throw new ValidationError(`Ange ${label}`); return 0; } const a = parseAmount(s); if (a == null || a < 0 || (required && a === 0)) throw new ValidationError(`Ogiltigt belopp: ${label}`); return a; };
const past = (input: Record<string, unknown>, k: string, label: string) => { const d = date(input, k, label); if (d > today()) throw new ValidationError('Datum framåt i tiden'); return d; };

type C = { id: number; holder: string; grave: string; years: number; starts_on: string; gross: number; net: number; paid_on: string | null; recognized: number; done: number };
const C_ = sql`c.id, c.holder, c.grave, c.years, to_char(c.starts_on,'YYYY-MM-DD') AS starts_on, c.gross::float8 AS gross, c.net::float8 AS net, to_char(c.paid_on,'YYYY-MM-DD') AS paid_on,
  (SELECT coalesce(sum(amount),0) FROM gc_recognitions r WHERE r.contract_id = c.id)::float8 AS recognized, (SELECT coalesce(max(month_to),0) FROM gc_recognitions r WHERE r.contract_id = c.id)::int AS done`;

export async function overview(companyId: number) {
  const t = today();
  const [contracts, plantings] = await Promise.all([
    sql<C[]>`SELECT ${C_} FROM gc_contracts c WHERE c.company_id = ${companyId} ORDER BY c.starts_on DESC, c.id DESC LIMIT 200`,
    sql<{ id: number; customer: string; season: string; gross: number; day: string }[]>`SELECT id, customer, season, gross::float8 AS gross, to_char(day,'YYYY-MM-DD') AS day FROM gc_plantings WHERE company_id = ${companyId} ORDER BY day DESC, id DESC LIMIT 30`,
  ]);
  return { plantings, contracts: contracts.map((c) => { const ends = addYears(c.starts_on, c.years); const due = c.paid_on ? Math.max(0, monthsElapsed(c.starts_on, c.years, t) - c.done) : 0;
    return { ...c, ends, due, prepaid: c.paid_on ? c.net - c.recognized : 0, ending: ends >= t && ends <= addDays(t, RENEW_DAYS), ended: ends < t }; }) };
}

export async function addContract(actor: Actor, input: Record<string, unknown>) {
  const holder = str(input, 'holder', { required: true, label: 'Gravrättsinnehavare', max: 200 }); const grave = str(input, 'grave', { required: true, label: 'Gravplats', max: 200 });
  const years = int(input, 'years', 'Antal år'); if (years < 1 || years > 25) throw new ValidationError('Avtalet kan gälla 1–25 år');
  const starts = date(input, 'starts_on', 'Startdatum'); const gross = amt(input, 'gross', 'avtalets pris inklusive moms');
  const [ins] = await sql<{ id: number }[]>`INSERT INTO gc_contracts (company_id, holder, grave, years, starts_on, gross, net) VALUES (${actor.companyId}, ${holder}, ${grave}, ${years}, ${starts}, ${gross}, ${paymentLines(gross, 1930).net}) RETURNING id`;
  await auditBy(sql, actor, 'create', 'gc_contract', ins.id, { years, gross });
  return ins.id;
}

/** Betalning i förskott: hela beloppet exklusive moms blir förutbetald intäkt */
export async function pay(actor: Actor, id: number, input: Record<string, unknown>) {
  const d = past(input, 'date', 'Betaldatum'); const bank = bankOf(input);
  return sql.begin(async (tx) => {
    const [c] = await tx<{ id: number; holder: string; grave: string; gross: number; paid_on: string | null }[]>`SELECT id, holder, grave, gross::float8 AS gross, to_char(paid_on,'YYYY-MM-DD') AS paid_on FROM gc_contracts WHERE id = ${id} AND company_id = ${actor.companyId} FOR UPDATE`;
    if (!c) throw new NotFoundError('Avtalet');
    if (c.paid_on) throw new ConflictError('Avtalet är redan betalt');
    const r = paymentLines(c.gross, bank);
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `Gravskötselavtal ${c.grave}: ${c.holder}`, lines: fromSigned(r.lines), sourceType: 'grave_contract', sourceId: id });
    await tx`UPDATE gc_contracts SET paid_on = ${d}, net = ${r.net}, voucher_id = ${v.id} WHERE id = ${id}`;
    await auditBy(tx, actor, 'pay', 'gc_contract', id, { gross: c.gross });
    return c.gross;
  });
}

/** För över intäkt linjärt för alla avtalsmånader som har gått på betalda avtal (t.ex. vid månads- eller årsbokslut) */
export async function recognize(actor: Actor, input: Record<string, unknown>) {
  const d = past(input, 'date', 'Bokföringsdatum');
  return sql.begin(async (tx) => {
    await tx`SELECT pg_advisory_xact_lock(hashtext(${'grave:' + actor.companyId}))`;
    const cs = await tx<{ id: number; grave: string; years: number; starts_on: string; net: number; done: number }[]>`SELECT c.id, c.grave, c.years, to_char(c.starts_on,'YYYY-MM-DD') AS starts_on, c.net::float8 AS net,
      (SELECT coalesce(max(month_to),0) FROM gc_recognitions r WHERE r.contract_id = c.id)::int AS done
      FROM gc_contracts c WHERE c.company_id = ${actor.companyId} AND c.paid_on IS NOT NULL AND c.paid_on <= ${d} ORDER BY c.id FOR UPDATE`;
    let total = 0, n = 0;
    for (const c of cs) {
      const m = monthsElapsed(c.starts_on, c.years, d); if (m <= c.done) continue;
      const a = cumulative(c.net, c.years, m) - cumulative(c.net, c.years, c.done);
      const [ins] = await tx<{ id: number }[]>`INSERT INTO gc_recognitions (company_id, contract_id, month_from, month_to, amount, day) VALUES (${actor.companyId}, ${c.id}, ${c.done + 1}, ${m}, ${a}, ${d}) ON CONFLICT DO NOTHING RETURNING id`;
      if (!ins) continue;
      if (a > 0) {
        const lines = recognitionLines(a);
        await ensure(tx, actor.companyId, lines);
        const v = await createVoucher(tx, { actor, date: d, description: `Gravskötsel ${c.grave}, avtalsmånad ${c.done + 1}–${m} av ${c.years * 12}`, lines: fromSigned(lines), sourceType: 'grave_recognition', sourceId: ins.id });
        await tx`UPDATE gc_recognitions SET voucher_id = ${v.id} WHERE id = ${ins.id}`;
      }
      total += a; n += m - c.done;
    }
    if (!n) throw new ConflictError('Det finns inga avtalsmånader att intäktsföra');
    await auditBy(tx, actor, 'recognize', 'gc_contract', null, { total, months: n });
    return { total, n };
  });
}

export async function addPlanting(actor: Actor, input: Record<string, unknown>) {
  const customer = str(input, 'customer', { required: true, label: 'Kund', max: 200 }); const season = str(input, 'season', { required: true, label: 'Säsong', max: 100 });
  const gross = amt(input, 'gross', 'priset inklusive moms'); const d = past(input, 'day', 'Fakturadatum'); const cid = optInt(input, 'contract_id', 'Avtal');
  return sql.begin(async (tx) => {
    if (cid != null) { const [c] = await tx`SELECT id FROM gc_contracts WHERE id = ${cid} AND company_id = ${actor.companyId}`; if (!c) throw new NotFoundError('Avtalet'); }
    const r = plantingLines(gross);
    const [ins] = await tx<{ id: number }[]>`INSERT INTO gc_plantings (company_id, contract_id, customer, season, gross, day) VALUES (${actor.companyId}, ${cid}, ${customer}, ${season}, ${gross}, ${d}) RETURNING id`;
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `Plantering ${season}: ${customer}`, lines: fromSigned(r.lines), sourceType: 'grave_planting', sourceId: ins.id });
    await tx`UPDATE gc_plantings SET voucher_id = ${v.id} WHERE id = ${ins.id}`;
    await auditBy(tx, actor, 'create', 'gc_planting', ins.id, { gross });
    return r;
  });
}

/** Att göra: avtal som löper ut inom 60 dagar */
export async function todoCount(companyId: number) {
  const t = today();
  const [r] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM gc_contracts WHERE company_id = ${companyId} AND (starts_on + make_interval(years => years))::date BETWEEN ${t} AND ${addDays(t, RENEW_DAYS)}`;
  return r.n;
}
