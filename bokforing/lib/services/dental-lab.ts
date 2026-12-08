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
import { monthEndOf } from '@/lib/garden';
import { ACCOUNTS, provisionLines, provisionOf, releaseLines, statementLines, warrantyEnds } from '@/lib/dental-lab';

const NAMES: Record<number, string> = { [ACCOUNTS.revenue]: 'Tandtekniska arbeten, momsfria', [ACCOUNTS.provision]: 'Avsättningar för garantier', [ACCOUNTS.warranty]: 'Garantikostnader',
  [ACCOUNTS.receivable]: 'Kundfordringar' };
const ensure = async (tx: Tx, companyId: number, lines: { account: number }[]) => { for (const l of lines) if (NAMES[l.account]) await tx`INSERT INTO accounts (company_id, number, name) VALUES (${companyId}, ${l.account}, ${NAMES[l.account]}) ON CONFLICT DO NOTHING`; };
const bankOf = (input: Record<string, unknown>) => { const b = int(input, 'bank_account', 'Bankkonto'); if (b < 1900 || b > 1999) throw new ValidationError('Välj ett bankkonto (19xx)'); return b; };
const amt = (input: Record<string, unknown>, k: string, label: string, required = true) => { const s = str(input, k); if (!s) { if (required) throw new ValidationError(`Ange ${label}`); return 0; } const a = parseAmount(s); if (a == null || a < 0 || (required && a === 0)) throw new ValidationError(`Ogiltigt belopp: ${label}`); return a; };
const past = (input: Record<string, unknown>, k: string, label: string) => { const d = date(input, k, label); if (d > today()) throw new ValidationError('Datum framåt i tiden'); return d; };

type O = { id: number; clinic: string; ref: string; work: string; price: number; alloy: number; promised_on: string; delivered_on: string | null; provision: number; used: number; released: number;
  remake_of: number | null; statement_id: number | null };
const O_ = sql`id, clinic, ref, work, price::float8 AS price, alloy::float8 AS alloy, to_char(promised_on,'YYYY-MM-DD') AS promised_on, to_char(delivered_on,'YYYY-MM-DD') AS delivered_on,
  provision::float8 AS provision, used::float8 AS used, released::float8 AS released, remake_of, statement_id`;
const getOrder = async (tx: Tx, companyId: number, id: number) => { const [o] = await tx<O[]>`SELECT ${O_} FROM dl_orders WHERE id = ${id} AND company_id = ${companyId} FOR UPDATE`; if (!o) throw new NotFoundError('Beställningen'); return o; };

export async function overview(companyId: number) {
  const t = today();
  const [orders, statements, unbilled] = await Promise.all([
    sql<O[]>`SELECT ${O_} FROM dl_orders WHERE company_id = ${companyId} AND (delivered_on IS NULL OR delivered_on >= ${addDays(t, -120)}) ORDER BY (delivered_on IS NULL) DESC, promised_on, id DESC LIMIT 300`,
    sql<{ id: number; clinic: string; month: string; total: number }[]>`SELECT id, clinic, month, total::float8 AS total FROM dl_statements WHERE company_id = ${companyId} ORDER BY month DESC, clinic LIMIT 30`,
    sql<{ clinic: string; month: string; n: number; total: number }[]>`SELECT clinic, to_char(delivered_on,'YYYY-MM') AS month, count(*)::int AS n, sum(price + alloy)::float8 AS total FROM dl_orders
      WHERE company_id = ${companyId} AND delivered_on IS NOT NULL AND statement_id IS NULL AND price + alloy > 0 GROUP BY 1, 2 ORDER BY 2, 1`,
  ]);
  const [p] = await sql<{ open: number; expired: number }[]>`SELECT coalesce(sum(provision - used - released),0)::float8 AS open,
    coalesce(sum(provision - used - released) FILTER (WHERE delivered_on <= ${t}::date - interval '2 years'),0)::float8 AS expired FROM dl_orders WHERE company_id = ${companyId} AND delivered_on IS NOT NULL`;
  return { statements, unbilled, provision: p.open, expired: p.expired,
    orders: orders.map((o) => ({ ...o, late: !o.delivered_on && o.promised_on < t, warrantyEnds: o.delivered_on ? warrantyEnds(o.delivered_on) : null })) };
}

export async function addOrder(actor: Actor, input: Record<string, unknown>) {
  const clinic = str(input, 'clinic', { required: true, label: 'Klinik', max: 200 }); const ref = str(input, 'ref', { required: true, label: 'Klinikens referens', max: 50 });
  if (/\d{6}[-+]?\d{4}/.test(ref)) throw new ValidationError('Ange klinikens referens – inte patientens personnummer');
  const work = str(input, 'work', { required: true, label: 'Arbete', max: 200 }); const price = amt(input, 'price', 'priset'); const alloy = amt(input, 'alloy', 'guld och legering', false);
  const promised = date(input, 'promised_on', 'Utlovad leverans');
  const [r] = await sql<{ id: number }[]>`INSERT INTO dl_orders (company_id, clinic, ref, work, price, alloy, promised_on) VALUES (${actor.companyId}, ${clinic}, ${ref}, ${work}, ${price}, ${alloy}, ${promised}) RETURNING id`;
  await auditBy(sql, actor, 'create', 'dl_order', r.id, { price, alloy });
  return r.id;
}

/** Leverans: garantiavsättning görs på arbetets värde */
export async function deliver(actor: Actor, id: number, input: Record<string, unknown>) {
  const d = past(input, 'date', 'Leveransdatum'); const pct = optInt(input, 'pct', 'Garantiavsättning') ?? 3; if (pct < 0 || pct > 20) throw new ValidationError('Garantiavsättningen ska vara 0–20 %');
  return sql.begin(async (tx) => {
    const o = await getOrder(tx, actor.companyId, id);
    if (o.delivered_on) throw new ConflictError('Beställningen är redan levererad');
    const prov = o.remake_of ? 0 : provisionOf(o.price + o.alloy, pct);
    if (prov) { const lines = provisionLines(prov); await ensure(tx, actor.companyId, lines);
      await createVoucher(tx, { actor, date: d, description: `Garantiavsättning ${o.work} (${o.clinic})`, lines: fromSigned(lines), sourceType: 'dental_lab_provision', sourceId: id }); }
    await tx`UPDATE dl_orders SET delivered_on = ${d}, provision = ${prov} WHERE id = ${id}`;
    await auditBy(tx, actor, 'deliver', 'dl_order', id, { provision: prov });
    return prov;
  });
}

/** Omgörning inom garantin: ny beställning utan pris, kostnaden täcks av originalets avsättning */
export async function remake(actor: Actor, id: number, input: Record<string, unknown>) {
  const d = past(input, 'date', 'Datum'); const cost = amt(input, 'cost', 'kostnaden för omgörningen'); const promised = date(input, 'promised_on', 'Utlovad leverans');
  return sql.begin(async (tx) => {
    const o = await getOrder(tx, actor.companyId, id);
    if (!o.delivered_on) throw new ConflictError('Beställningen är inte levererad');
    if (o.remake_of) throw new ConflictError('Gör om originalbeställningen');
    if (d > warrantyEnds(o.delivered_on)) throw new ConflictError(`Garantin gick ut ${warrantyEnds(o.delivered_on)} – registrera en ny beställning`);
    const use = Math.min(cost, o.provision - o.used - o.released);
    const [ins] = await tx<{ id: number }[]>`INSERT INTO dl_orders (company_id, clinic, ref, work, price, promised_on, remake_of) VALUES (${actor.companyId}, ${o.clinic}, ${o.ref}, ${'Omgörning: ' + o.work}, 0, ${promised}, ${id}) RETURNING id`;
    if (use > 0) { const lines = releaseLines(use); await ensure(tx, actor.companyId, lines);
      await createVoucher(tx, { actor, date: d, description: `Garantiomgörning ${o.work} (${o.clinic})`, lines: fromSigned(lines), sourceType: 'dental_lab_remake', sourceId: ins.id });
      await tx`UPDATE dl_orders SET used = used + ${use} WHERE id = ${id}`; }
    await auditBy(tx, actor, 'remake', 'dl_order', id, { cost, used: use });
    return { use, over: cost - use };
  });
}

/** Månadsfaktura per klinik för levererade arbeten i månaden som inte är fakturerade – kan köras igen för leveranser som kommit till efteråt */
export async function invoiceMonth(actor: Actor, input: Record<string, unknown>) {
  const month = str(input, 'month'); if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new ValidationError('Ange månaden (ÅÅÅÅ-MM)');
  if (month > today().slice(0, 7)) throw new ValidationError('Månaden har inte börjat');
  const d = monthEndOf(month) > today() ? today() : monthEndOf(month);
  return sql.begin(async (tx) => {
    await tx`SELECT pg_advisory_xact_lock(hashtext(${'dental_lab:' + actor.companyId}))`;
    const groups = await tx<{ clinic: string; total: number; ids: number[] }[]>`SELECT clinic, sum(price + alloy)::float8 AS total, array_agg(id) AS ids FROM dl_orders
      WHERE company_id = ${actor.companyId} AND delivered_on IS NOT NULL AND to_char(delivered_on,'YYYY-MM') = ${month} AND statement_id IS NULL AND price + alloy > 0 GROUP BY clinic ORDER BY clinic`;
    let n = 0, total = 0;
    for (const g of groups) {
      const [ins] = await tx<{ id: number }[]>`INSERT INTO dl_statements (company_id, clinic, month, total) VALUES (${actor.companyId}, ${g.clinic}, ${month}, ${g.total}) RETURNING id`;
      const lines = statementLines(g.total); await ensure(tx, actor.companyId, lines);
      const v = await createVoucher(tx, { actor, date: d, description: `Tandtekniska arbeten ${month}: ${g.clinic} (momsfritt)`, lines: fromSigned(lines), sourceType: 'dental_lab_statement', sourceId: ins.id });
      await tx`UPDATE dl_statements SET voucher_id = ${v.id} WHERE id = ${ins.id}`;
      await tx`UPDATE dl_orders SET statement_id = ${ins.id} WHERE company_id = ${actor.companyId} AND id = ANY(${g.ids})`;
      n++; total += g.total;
    }
    if (!n) throw new ConflictError('Det finns inga levererade arbeten att fakturera för månaden');
    await auditBy(tx, actor, 'invoice_month', 'dl_statement', null, { month, n, total });
    return { n, total };
  });
}

/** Lös upp avsättningar där garantin har gått ut */
export async function releaseExpired(actor: Actor, input: Record<string, unknown>) {
  const d = past(input, 'date', 'Datum');
  return sql.begin(async (tx) => {
    const rows = await tx<{ id: number; left: number }[]>`SELECT id, (provision - used - released)::float8 AS left FROM dl_orders WHERE company_id = ${actor.companyId} AND delivered_on IS NOT NULL
      AND delivered_on <= ${d}::date - interval '2 years' AND provision - used - released > 0 FOR UPDATE`;
    const total = rows.reduce((s, r) => s + r.left, 0);
    if (!total) throw new ConflictError('Det finns inga utgångna garantiavsättningar');
    const lines = releaseLines(total); await ensure(tx, actor.companyId, lines);
    await createVoucher(tx, { actor, date: d, description: 'Upplösning av utgångna garantiavsättningar', lines: fromSigned(lines), sourceType: 'dental_lab_release', sourceId: rows[0].id });
    await tx`UPDATE dl_orders SET released = provision - used WHERE company_id = ${actor.companyId} AND id = ANY(${rows.map((r) => r.id)})`;
    await auditBy(tx, actor, 'release', 'dl_order', null, { total, n: rows.length });
    return total;
  });
}

/** Att göra: beställningar som inte levererats till utlovat datum */
export async function todoCount(companyId: number) {
  const [r] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM dl_orders WHERE company_id = ${companyId} AND delivered_on IS NULL AND promised_on < ${today()}`;
  return r.n;
}
