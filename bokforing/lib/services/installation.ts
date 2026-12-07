import 'server-only';
import { sql, type Tx } from '@/lib/db';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors';
import { auditBy } from '@/lib/server/audit';
import { createVoucher } from '@/lib/server/ledger';
import { fromSigned } from '@/lib/ledger-lines';
import { parseAmount } from '@/lib/money';
import { addDays, today } from '@/lib/format';
import { COMBINED_MAX, REDUCTION } from '@/lib/rotrut';
import { maskPnr, normPnr, validPnr } from '@/lib/cleaning';
import { date, int, str, bool } from './input';
import type { Actor } from './actor';
import { ACCOUNTS, KINDS, STALE_DAYS, invoiceLines, totals, wipLines, type Kind, type Line } from '@/lib/installation';
import { parseHours } from '@/lib/architect';

const NAMES: Record<number, string> = { [ACCOUNTS.labour]: 'Installationstjänster, 25 % moms', [ACCOUNTS.material]: 'Material installation, 25 % moms', [ACCOUNTS.builder]: 'Försäljning inom byggsektorn, omvänd skattskyldighet',
  [ACCOUNTS.wip]: 'Pågående arbeten, installation', [ACCOUNTS.wipChange]: 'Förändring pågående arbeten', [ACCOUNTS.rot]: 'Fordran Skatteverket ROT/RUT', [ACCOUNTS.vat25]: 'Utgående moms 25 %', [ACCOUNTS.receivable]: 'Kundfordringar' };
const ensure = async (tx: Tx, companyId: number, lines: { account: number }[]) => { for (const l of lines) if (NAMES[l.account]) await tx`INSERT INTO accounts (company_id, number, name) VALUES (${companyId}, ${l.account}, ${NAMES[l.account]}) ON CONFLICT DO NOTHING`; };
const amt = (input: Record<string, unknown>, k: string, label: string, required = true) => { const s = str(input, k); if (!s) { if (required) throw new ValidationError(`Ange ${label}`); return 0; } const a = parseAmount(s); if (a == null || a < 0 || (required && a === 0)) throw new ValidationError(`Ogiltigt belopp: ${label}`); return a; };
const past = (input: Record<string, unknown>, k: string, label: string) => { const d = date(input, k, label); if (d > today()) throw new ValidationError('Datum framåt i tiden'); return d; };

type Order = { id: number; customer: string; kind: Kind; property: string; pnr: string | null; rate: number; markup_pct: number; created_on: string; invoiced_on: string | null; net: number | null; vat: number | null; rot: number | null };
const O = sql`id, customer, kind, property, pnr, rate::float8 AS rate, markup_pct, to_char(created_on,'YYYY-MM-DD') AS created_on, to_char(invoiced_on,'YYYY-MM-DD') AS invoiced_on, net::float8 AS net, vat::float8 AS vat, rot::float8 AS rot`;
type DbLine = Line & { id: number; order_id: number; day: string; description: string };
const LN = sql`id, order_id, to_char(day,'YYYY-MM-DD') AS day, kind, description, qty::float8 AS qty, amount::float8 AS amount, on_call`;
const monthEndOf = (month: string) => { const [y, m] = month.split('-').map(Number); return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10); };
const prevMonth = (t: string) => { const y = Number(t.slice(0, 4)), m = Number(t.slice(5, 7)); return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`; };

export async function overview(companyId: number) {
  const t = today(), stale = addDays(t, -STALE_DAYS);
  const [orders, lines, wip] = await Promise.all([
    sql<Order[]>`SELECT ${O} FROM inst_orders WHERE company_id = ${companyId} AND (invoiced_on IS NULL OR invoiced_on >= ${addDays(t, -90)}) ORDER BY (invoiced_on IS NULL) DESC, created_on DESC, id DESC LIMIT 100`,
    sql<DbLine[]>`SELECT ${LN} FROM inst_lines l WHERE company_id = ${companyId} AND order_id IN (SELECT id FROM inst_orders WHERE company_id = ${companyId} AND (invoiced_on IS NULL OR invoiced_on >= ${addDays(t, -90)})) ORDER BY day, id`,
    sql<{ month: string; value: number; delta: number }[]>`SELECT month, value::float8 AS value, delta::float8 AS delta FROM inst_wip WHERE company_id = ${companyId} ORDER BY month DESC LIMIT 12`,
  ]);
  const by = new Map<number, DbLine[]>();
  for (const l of lines) by.set(l.order_id, [...(by.get(l.order_id) ?? []), l]);
  return {
    orders: orders.map((o) => {
      const ls = by.get(o.id) ?? [];
      const last = ls.length ? ls[ls.length - 1].day : o.created_on;
      return { ...o, pnr: o.pnr ? maskPnr(o.pnr) : null, lines: ls, sum: totals(ls, o.rate, o.markup_pct), stale: !o.invoiced_on && last < stale };
    }),
    wip, nextWip: prevMonth(t),
  };
}

export async function createOrder(actor: Actor, input: Record<string, unknown>) {
  const customer = str(input, 'customer', { required: true, label: 'Kund', max: 200 }); const kind = str(input, 'kind') as Kind;
  if (!(kind in KINDS)) throw new ValidationError('Välj kundtyp');
  const property = str(input, 'property', { max: 200 });
  if (kind === 'private' && !property) throw new ValidationError('ROT kräver fastighetsbeteckning eller bostadsrättens lägenhetsnummer');
  let pnr: string | null = null;
  if (kind === 'private') { pnr = normPnr(str(input, 'pnr', { required: true, label: 'Personnummer (för ROT)', max: 15 })); if (!validPnr(pnr)) throw new ValidationError('Ange köparens personnummer med tolv siffror (ÅÅÅÅMMDDNNNN)'); }
  const rate = amt(input, 'rate', 'timpriset exklusive moms'); const markup = int(input, 'markup_pct', 'Materialpåslag');
  if (markup < 0 || markup > 200) throw new ValidationError('Materialpåslaget ska vara 0–200 %');
  const started = past(input, 'created_on', 'Startdatum');
  return sql.begin(async (tx) => {
    await tx`SELECT pg_advisory_xact_lock(hashtext(${'inst_wip:' + actor.companyId}))`;
    const [w] = await tx<{ n: number }[]>`SELECT count(*)::int AS n FROM inst_wip WHERE company_id = ${actor.companyId} AND month >= ${started.slice(0, 7)}`;
    if (w.n) throw new ConflictError('Pågående arbeten är redan värderade för startmånaden – välj ett senare datum');
    const [o] = await tx<{ id: number }[]>`INSERT INTO inst_orders (company_id, customer, kind, property, pnr, rate, markup_pct, created_on) VALUES (${actor.companyId}, ${customer}, ${kind}, ${property}, ${pnr}, ${rate}, ${markup}, ${started}) RETURNING id`;
    await auditBy(tx, actor, 'create', 'inst_order', o.id, { kind });
    return o.id;
  });
}

export async function addLine(actor: Actor, id: number, input: Record<string, unknown>) {
  const kind = str(input, 'kind') as Line['kind'];
  if (!['hours', 'material', 'travel'].includes(kind)) throw new ValidationError('Välj typ av rad');
  const d = past(input, 'day', 'Datum'); const description = str(input, 'description', { max: 200 });
  let qty = 0, amount = 0;
  if (kind === 'hours') { const h = parseHours(str(input, 'qty')); if (h == null || h > 24) throw new ValidationError('Ange antal timmar (högst 24 per rad)'); qty = h; }
  else amount = amt(input, 'amount', kind === 'material' ? 'materialets inköpspris exklusive moms' : 'reseersättningen exklusive moms');
  const onCall = kind === 'hours' && bool(input, 'on_call');
  return sql.begin(async (tx) => {
    const [o] = await tx<Order[]>`SELECT ${O} FROM inst_orders WHERE id = ${id} AND company_id = ${actor.companyId} FOR UPDATE`;
    if (!o) throw new NotFoundError('Ordern');
    if (o.invoiced_on) throw new ConflictError('Ordern är redan fakturerad');
    if (d < o.created_on) throw new ValidationError('Datum före orderns start');
    await tx`SELECT pg_advisory_xact_lock(hashtext(${'inst_wip:' + actor.companyId}))`;
    const [w] = await tx<{ n: number }[]>`SELECT count(*)::int AS n FROM inst_wip WHERE company_id = ${actor.companyId} AND month >= ${d.slice(0, 7)}`;
    if (w.n) throw new ConflictError('Pågående arbeten är redan värderade för månaden – välj ett senare datum');
    await tx`INSERT INTO inst_lines (company_id, order_id, day, kind, description, qty, amount, on_call) VALUES (${actor.companyId}, ${id}, ${d}, ${kind}, ${description}, ${qty}, ${amount}, ${onCall})`;
    await auditBy(tx, actor, 'line', 'inst_order', id, { kind, qty, amount, onCall });
    return kind;
  });
}

export async function invoiceOrder(actor: Actor, id: number, input: Record<string, unknown>) {
  const d = past(input, 'date', 'Fakturadatum');
  return sql.begin(async (tx) => {
    const [o] = await tx<Order[]>`SELECT ${O} FROM inst_orders WHERE id = ${id} AND company_id = ${actor.companyId} FOR UPDATE`;
    if (!o) throw new NotFoundError('Ordern');
    if (o.invoiced_on) throw new ConflictError('Ordern är redan fakturerad');
    const ls = await tx<DbLine[]>`SELECT ${LN} FROM inst_lines WHERE order_id = ${id} ORDER BY day`;
    if (!ls.length) throw new ValidationError('Ordern har inga rader att fakturera');
    if (d < ls[ls.length - 1].day) throw new ValidationError('Fakturadatum före sista raden');
    await tx`SELECT pg_advisory_xact_lock(hashtext(${'inst_wip:' + actor.companyId}))`;
    const [w] = await tx<{ n: number }[]>`SELECT count(*)::int AS n FROM inst_wip WHERE company_id = ${actor.companyId} AND month >= ${d.slice(0, 7)}`;
    if (w.n) throw new ConflictError('Pågående arbeten är redan värderade för månaden – välj ett senare fakturadatum');
    const t = totals(ls, o.rate, o.markup_pct);
    let cap = 0;
    if (o.kind === 'private' && o.pnr) {
      // Samma lås som RUT i städmodulen: ROT och RUT delar köparens gemensamma tak
      await tx`SELECT pg_advisory_xact_lock(hashtext(${'cleaning_rut:' + actor.companyId + ':' + o.pnr}))`;
      const year = d.slice(0, 4);
      const [u] = await tx<{ rot: number; rut: number }[]>`SELECT
        (SELECT coalesce(sum(rot),0)::float8 FROM inst_orders WHERE company_id = ${actor.companyId} AND kind = 'private' AND pnr = ${o.pnr} AND to_char(invoiced_on,'YYYY') = ${year}) AS rot,
        (SELECT coalesce(sum(i.rut),0)::float8 FROM cleaning_invoices i JOIN cleaning_contracts c ON c.id = i.contract_id WHERE i.company_id = ${actor.companyId} AND c.pnr = ${o.pnr} AND left(i.period, 4) = ${year}) AS rut`;
      cap = Math.min(REDUCTION.rot.maxPerYear - u.rot, COMBINED_MAX - u.rot - u.rut);
    }
    const r = invoiceLines(o.kind, t, cap);
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `Serviceorder ${id}: ${o.customer}${o.kind === 'builder' ? ' (omvänd byggmoms)' : ''}`, lines: fromSigned(r.lines), sourceType: 'inst_invoice', sourceId: id });
    await tx`UPDATE inst_orders SET invoiced_on = ${d}, net = ${t.net}, vat = ${r.vat}, rot = ${r.rot}, voucher_id = ${v.id} WHERE id = ${id}`;
    await auditBy(tx, actor, 'invoice', 'inst_order', id, { net: t.net, rot: r.rot });
    return { gross: r.gross, rot: r.rot };
  });
}

/** Värdera pågående (ofakturerade) arbeten vid ett månadsslut och boka ändringen mot förra värderingen */
export async function valueWip(actor: Actor, input: Record<string, unknown>) {
  const month = str(input, 'month', { required: true, label: 'Månad' });
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new ValidationError('Månad måste anges som ÅÅÅÅ-MM');
  const end = monthEndOf(month);
  if (end >= today()) throw new ValidationError('Månaden är inte slut än');
  return sql.begin(async (tx) => {
    await tx`SELECT pg_advisory_xact_lock(hashtext(${'inst_wip:' + actor.companyId}))`;
    const [prev] = await tx<{ month: string; value: number }[]>`SELECT month, value::float8 AS value FROM inst_wip WHERE company_id = ${actor.companyId} ORDER BY month DESC LIMIT 1`;
    if (prev && prev.month >= month) throw new ConflictError('Pågående arbeten är redan värderade för den här eller en senare månad');
    const orders = await tx<Order[]>`SELECT ${O} FROM inst_orders WHERE company_id = ${actor.companyId} AND created_on <= ${end} AND (invoiced_on IS NULL OR invoiced_on > ${end}) FOR UPDATE`;
    let value = 0;
    if (orders.length) {
      const ls = await tx<DbLine[]>`SELECT ${LN} FROM inst_lines WHERE order_id IN ${tx(orders.map((o) => o.id))} AND day <= ${end}`;
      for (const o of orders) value += totals(ls.filter((l) => l.order_id === o.id), o.rate, o.markup_pct).net;
    }
    const delta = value - (prev?.value ?? 0);
    const ins = await tx<{ id: number }[]>`INSERT INTO inst_wip (company_id, month, value, delta) VALUES (${actor.companyId}, ${month}, ${value}, ${delta}) RETURNING id`;
    if (delta) {
      const lines = wipLines(delta);
      await ensure(tx, actor.companyId, lines);
      const v = await createVoucher(tx, { actor, date: end, description: `Pågående arbeten ${month}`, lines: fromSigned(lines), sourceType: 'inst_wip', sourceId: ins[0].id });
      await tx`UPDATE inst_wip SET voucher_id = ${v.id} WHERE id = ${ins[0].id}`;
    }
    await auditBy(tx, actor, 'value', 'inst_wip', ins[0].id, { month, value, delta });
    return value;
  });
}

/** Att göra: öppna ordrar utan ny rad på 30 dagar */
export async function todoCount(companyId: number) {
  const [r] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM inst_orders o WHERE company_id = ${companyId} AND invoiced_on IS NULL
    AND coalesce((SELECT max(day) FROM inst_lines WHERE order_id = o.id), created_on) < ${addDays(today(), -STALE_DAYS)}`;
  return r.n;
}
