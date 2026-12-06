import 'server-only';
import { sql, type Tx } from '@/lib/db';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors';
import { auditBy } from '@/lib/server/audit';
import { createVoucher } from '@/lib/server/ledger';
import { fromSigned } from '@/lib/ledger-lines';
import { parseAmount } from '@/lib/money';
import { monthEnd, today } from '@/lib/format';
import { date, int, str } from './input';
import type { Actor } from './actor';
import { ACCOUNTS, RUT_CAP, invoiceLines, maskPnr, materialLines, normPnr, rutFor, rutPaidLines, validPnr } from '@/lib/cleaning';

const NAMES: Record<number, string> = { [ACCOUNTS.cleaning]: 'Städtjänster, 25 % moms', [ACCOUNTS.vat]: 'Utgående moms 25 %', [ACCOUNTS.receivable]: 'Kundfordringar', [ACCOUNTS.rut]: 'Kundfordringar – delad faktura (ROT/RUT)',
  [ACCOUNTS.materials]: 'Förbrukningsmaterial', [ACCOUNTS.inVat]: 'Debiterad ingående moms' };
const ensure = async (tx: Tx, companyId: number, lines: { account: number }[]) => { for (const l of lines) if (NAMES[l.account]) await tx`INSERT INTO accounts (company_id, number, name) VALUES (${companyId}, ${l.account}, ${NAMES[l.account]}) ON CONFLICT DO NOTHING`; };
const bankOf = (input: Record<string, unknown>) => { const b = int(input, 'bank_account', 'Bankkonto'); if (b < 1900 || b > 1999) throw new ValidationError('Välj ett bankkonto (19xx)'); return b; };
const amt = (input: Record<string, unknown>, k: string, label: string, required = true) => { const s = str(input, k); if (!s) { if (required) throw new ValidationError(`Ange ${label}`); return 0; } const a = parseAmount(s); if (a == null || a < 0 || (required && a === 0)) throw new ValidationError(`Ogiltigt belopp: ${label}`); return a; };
const past = (input: Record<string, unknown>, k: string, label: string) => { const d = date(input, k, label); if (d > today()) throw new ValidationError('Datum framåt i tiden'); return d; };
const isPeriod = (p: string) => /^\d{4}-(0[1-9]|1[0-2])$/.test(p);
const prevPeriod = (t: string) => { const [y, m] = t.split('-').map(Number); return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`; };

type Contract = { id: number; customer: string; kind: 'private' | 'business'; pnr: string | null; price: number; start_on: string; ended_on: string | null };
const CON = sql`id, customer, kind, pnr, price::float8 AS price, to_char(start_on,'YYYY-MM-DD') AS start_on, to_char(ended_on,'YYYY-MM-DD') AS ended_on`;
type Visit = { id: number; contract_id: number; visited_on: string; price: number; invoice_id: number | null };
type Invoice = { id: number; contract_id: number; period: string; net: number; vat: number; rut: number; rut_paid_on: string | null };

/** Använt RUT-utrymme för personen under året (alla avtal med samma personnummer) */
async function rutUsed(db: Tx | typeof sql, companyId: number, pnr: string, year: string) {
  const [r] = await db<{ s: number }[]>`SELECT coalesce(sum(i.rut),0)::float8 AS s FROM cleaning_invoices i JOIN cleaning_contracts c ON c.id = i.contract_id
    WHERE i.company_id = ${companyId} AND c.pnr = ${pnr} AND left(i.period, 4) = ${year}`;
  return r.s;
}

export async function overview(companyId: number) {
  const t = today(), prev = prevPeriod(t);
  const [contracts, visits, invoices, materials] = await Promise.all([
    sql<Contract[]>`SELECT ${CON} FROM cleaning_contracts WHERE company_id = ${companyId} ORDER BY ended_on NULLS FIRST, customer`,
    sql<Visit[]>`SELECT id, contract_id, to_char(visited_on,'YYYY-MM-DD') AS visited_on, price::float8 AS price, invoice_id FROM cleaning_visits WHERE company_id = ${companyId} AND (invoice_id IS NULL OR visited_on > current_date - 62) ORDER BY visited_on DESC, id DESC LIMIT 400`,
    sql<Invoice[]>`SELECT id, contract_id, period, net::float8 AS net, vat::float8 AS vat, rut::float8 AS rut, to_char(rut_paid_on,'YYYY-MM-DD') AS rut_paid_on FROM cleaning_invoices WHERE company_id = ${companyId} ORDER BY (rut > 0 AND rut_paid_on IS NULL) DESC, period DESC LIMIT 100`,
    sql<{ id: number; day: string; description: string; gross: number }[]>`SELECT id, to_char(day,'YYYY-MM-DD') AS day, description, gross::float8 AS gross FROM cleaning_materials WHERE company_id = ${companyId} ORDER BY day DESC, id DESC LIMIT 20`,
  ]);
  return {
    contracts: contracts.map((c) => {
      const open = visits.filter((v) => v.contract_id === c.id && !v.invoice_id);
      const periods = [...new Set(open.filter((v) => v.visited_on.slice(0, 7) <= prev).map((v) => v.visited_on.slice(0, 7)))].sort();
      return { ...c, pnr: c.pnr ? maskPnr(c.pnr) : null, open: open.length, periods };
    }),
    visits, materials, prev,
    invoices: invoices.map((i) => ({ ...i, customer: contracts.find((c) => c.id === i.contract_id)?.customer ?? '' })),
    rutOpen: invoices.filter((i) => i.rut > 0 && !i.rut_paid_on).reduce((s, i) => s + i.rut, 0),
  };
}

export async function addContract(actor: Actor, input: Record<string, unknown>) {
  const customer = str(input, 'customer', { required: true, label: 'Kund', max: 200 }); const kind = str(input, 'kind');
  if (kind !== 'private' && kind !== 'business') throw new ValidationError('Välj privat- eller företagskund');
  let pnr: string | null = null;
  if (kind === 'private') { pnr = normPnr(str(input, 'pnr', { required: true, label: 'Personnummer (för RUT)', max: 15 })); if (!validPnr(pnr)) throw new ValidationError('Ange personnummer med tolv siffror (ÅÅÅÅMMDDNNNN)'); }
  const price = amt(input, 'price', 'priset per besök exklusive moms'); const start = date(input, 'start_on', 'Startdatum');
  const [r] = await sql<{ id: number }[]>`INSERT INTO cleaning_contracts (company_id, customer, kind, pnr, price, start_on) VALUES (${actor.companyId}, ${customer}, ${kind}, ${pnr}, ${price}, ${start}) RETURNING id`;
  await auditBy(sql, actor, 'create', 'cleaning_contract', r.id, { kind, price });
}

export async function addVisit(actor: Actor, id: number, input: Record<string, unknown>) {
  const d = past(input, 'visited_on', 'Datum');
  return sql.begin(async (tx) => {
    const [c] = await tx<Contract[]>`SELECT ${CON} FROM cleaning_contracts WHERE id = ${id} AND company_id = ${actor.companyId} FOR UPDATE`;
    if (!c) throw new NotFoundError('Avtalet');
    const [inv] = await tx<{ id: number }[]>`SELECT id FROM cleaning_invoices WHERE contract_id = ${id} AND period = ${d.slice(0, 7)}`;
    if (inv) throw new ValidationError('Månaden är redan fakturerad för avtalet');
    if (d < c.start_on || (c.ended_on && d > c.ended_on)) throw new ValidationError('Besöket ligger utanför avtalstiden');
    const price = str(input, 'price') ? amt(input, 'price', 'priset exklusive moms') : c.price;
    const [v] = await tx<{ id: number }[]>`INSERT INTO cleaning_visits (company_id, contract_id, visited_on, price) VALUES (${actor.companyId}, ${id}, ${d}, ${price}) RETURNING id`;
    await auditBy(tx, actor, 'create', 'cleaning_visit', v.id, { price });
  });
}

/** Månadsfaktura för ett avtal. Privatkunder: RUT dras av inom årets tak och begärs från Skatteverket. */
export async function invoiceMonth(actor: Actor, id: number, input: Record<string, unknown>) {
  const period = str(input, 'period');
  if (!isPeriod(period)) throw new ValidationError('Ange månad (ÅÅÅÅ-MM)');
  if (period >= today().slice(0, 7)) throw new ValidationError('Månaden är inte slut än');
  return sql.begin(async (tx) => {
    const [c] = await tx<Contract[]>`SELECT ${CON} FROM cleaning_contracts WHERE id = ${id} AND company_id = ${actor.companyId} FOR UPDATE`;
    if (!c) throw new NotFoundError('Avtalet');
    if (c.pnr) await tx`SELECT pg_advisory_xact_lock(hashtext(${'cleaning_rut:' + actor.companyId + ':' + c.pnr}))`;
    const visits = await tx<Visit[]>`SELECT id, contract_id, to_char(visited_on,'YYYY-MM-DD') AS visited_on, price::float8 AS price, invoice_id FROM cleaning_visits
      WHERE contract_id = ${id} AND invoice_id IS NULL AND to_char(visited_on,'YYYY-MM') = ${period} FOR UPDATE`;
    if (!visits.length) throw new ValidationError('Inga ofakturerade besök den månaden');
    const net = visits.reduce((s, v) => s + v.price, 0);
    const gross = net + Math.round(net * 25 / 100);
    const rut = c.kind === 'private' && c.pnr ? rutFor(gross, await rutUsed(tx, actor.companyId, c.pnr, period.slice(0, 4))) : 0;
    const l = invoiceLines({ net, rut });
    const ins = await tx<{ id: number }[]>`INSERT INTO cleaning_invoices (company_id, contract_id, period, net, vat, rut) VALUES (${actor.companyId}, ${id}, ${period}, ${net}, ${l.vat}, ${rut}) ON CONFLICT (contract_id, period) DO NOTHING RETURNING id`;
    if (!ins.length) throw new ConflictError('Månaden är redan fakturerad');
    await ensure(tx, actor.companyId, l.lines);
    const v = await createVoucher(tx, { actor, date: monthEnd(period), description: `Städning ${period}: ${c.customer}${rut ? ' (RUT)' : ''}`, lines: fromSigned(l.lines), sourceType: 'cleaning_invoice', sourceId: ins[0].id });
    await tx`UPDATE cleaning_invoices SET voucher_id = ${v.id} WHERE id = ${ins[0].id}`;
    await tx`UPDATE cleaning_visits SET invoice_id = ${ins[0].id} WHERE id IN ${tx(visits.map((x) => x.id))}`;
    await auditBy(tx, actor, 'invoice', 'cleaning_invoice', ins[0].id, { net, rut });
    return { customer: l.customer, rut, capped: c.kind === 'private' && rut < Math.round(gross / 2), cap: RUT_CAP };
  });
}

/** Skatteverket har betalat ut RUT för fakturan */
export async function rutPaid(actor: Actor, id: number, input: Record<string, unknown>) {
  const d = past(input, 'date', 'Datum'); const bank = bankOf(input);
  return sql.begin(async (tx) => {
    const [i] = await tx<Invoice[]>`SELECT id, contract_id, period, net::float8 AS net, vat::float8 AS vat, rut::float8 AS rut, to_char(rut_paid_on,'YYYY-MM-DD') AS rut_paid_on FROM cleaning_invoices WHERE id = ${id} AND company_id = ${actor.companyId} FOR UPDATE`;
    if (!i) throw new NotFoundError('Fakturan');
    if (!i.rut) throw new ValidationError('Fakturan har inget RUT-avdrag');
    if (i.rut_paid_on) throw new ConflictError('RUT är redan utbetalt');
    const lines = rutPaidLines(i.rut, bank);
    await ensure(tx, actor.companyId, lines);
    await createVoucher(tx, { actor, date: d, description: `RUT från Skatteverket, städning ${i.period}`, lines: fromSigned(lines), sourceType: 'cleaning_rut_paid', sourceId: id });
    await tx`UPDATE cleaning_invoices SET rut_paid_on = ${d} WHERE id = ${id}`;
    await auditBy(tx, actor, 'rut_paid', 'cleaning_invoice', id, {});
    return i.rut;
  });
}

export async function addMaterial(actor: Actor, input: Record<string, unknown>) {
  const d = past(input, 'day', 'Datum'); const description = str(input, 'description', { required: true, label: 'Beskrivning', max: 200 }); const gross = amt(input, 'gross', 'beloppet inklusive moms');
  const bank = bankOf(input);
  return sql.begin(async (tx) => {
    const [row] = await tx<{ id: number }[]>`INSERT INTO cleaning_materials (company_id, day, description, gross) VALUES (${actor.companyId}, ${d}, ${description}, ${gross}) RETURNING id`;
    const r = materialLines(gross, bank);
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `Städmaterial: ${description}`, lines: fromSigned(r.lines), sourceType: 'cleaning_material', sourceId: row.id });
    await tx`UPDATE cleaning_materials SET voucher_id = ${v.id} WHERE id = ${row.id}`;
    await auditBy(tx, actor, 'create', 'cleaning_material', row.id, { gross });
    return r.vat;
  });
}

/** Att göra: utförda besök från tidigare månader som inte fakturerats */
export async function todoCount(companyId: number) {
  const [r] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM cleaning_visits WHERE company_id = ${companyId} AND invoice_id IS NULL AND visited_on < ${today().slice(0, 7) + '-01'}`;
  return r.n;
}
