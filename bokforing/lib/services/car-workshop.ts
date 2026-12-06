import 'server-only';
import { sql, type Tx } from '@/lib/db';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors';
import { auditBy } from '@/lib/server/audit';
import { createVoucher } from '@/lib/server/ledger';
import { fromSigned } from '@/lib/ledger-lines';
import { parseAmount } from '@/lib/money';
import { today } from '@/lib/format';
import { date, str } from './input';
import type { Actor } from './actor';
import { ACCOUNTS, deliverLines, normReg, partsUseLines, validReg } from '@/lib/car-workshop';

const NAMES: Record<number, string> = { [ACCOUNTS.labour]: 'Verkstadsarbete, 25 % moms', [ACCOUNTS.parts]: 'Reservdelar, 25 % moms', [ACCOUNTS.vat]: 'Utgående moms 25 %', [ACCOUNTS.receivable]: 'Kundfordringar',
  [ACCOUNTS.warranty]: 'Fordran tillverkare, garantiarbeten', [ACCOUNTS.stock]: 'Lager av handelsvaror', [ACCOUNTS.wip]: 'Pågående arbeten, verkstad', [ACCOUNTS.cost]: 'Inköp material och varor' };
const ensure = async (tx: Tx, companyId: number, lines: { account: number }[]) => { for (const l of lines) if (NAMES[l.account]) await tx`INSERT INTO accounts (company_id, number, name) VALUES (${companyId}, ${l.account}, ${NAMES[l.account]}) ON CONFLICT DO NOTHING`; };
const amt = (input: Record<string, unknown>, k: string, label: string, required = true) => { const s = str(input, k); if (!s) { if (required) throw new ValidationError(`Ange ${label}`); return 0; } const a = parseAmount(s); if (a == null || a < 0 || (required && a === 0)) throw new ValidationError(`Ogiltigt belopp: ${label}`); return a; };
const past = (input: Record<string, unknown>, k: string, label: string) => { const d = date(input, k, label); if (d > today()) throw new ValidationError('Datum framåt i tiden'); return d; };

type Order = { id: number; customer: string; reg_no: string; complaint: string; opened_on: string; warranty: boolean; finished_on: string | null; delivered_on: string | null };
const ORD = sql`id, customer, reg_no, complaint, to_char(opened_on,'YYYY-MM-DD') AS opened_on, warranty, to_char(finished_on,'YYYY-MM-DD') AS finished_on, to_char(delivered_on,'YYYY-MM-DD') AS delivered_on`;
type Line = { id: number; order_id: number; kind: 'labour' | 'parts'; description: string; amount: number; cost: number; used_on: string };
const sums = (lines: Line[]) => ({ labour: lines.filter((l) => l.kind === 'labour').reduce((s, l) => s + l.amount, 0), parts: lines.filter((l) => l.kind === 'parts').reduce((s, l) => s + l.amount, 0), cost: lines.reduce((s, l) => s + l.cost, 0) });

export async function overview(companyId: number) {
  const [orders, lines] = await Promise.all([
    sql<Order[]>`SELECT ${ORD} FROM workshop_orders WHERE company_id = ${companyId} ORDER BY (delivered_on IS NULL) DESC, opened_on DESC, id DESC LIMIT 200`,
    sql<Line[]>`SELECT l.id, l.order_id, l.kind, l.description, l.amount::float8 AS amount, l.cost::float8 AS cost, to_char(l.used_on,'YYYY-MM-DD') AS used_on FROM workshop_order_lines l
      JOIN workshop_orders o ON o.id = l.order_id WHERE l.company_id = ${companyId} AND (o.delivered_on IS NULL OR o.delivered_on > current_date - 60) ORDER BY l.id`,
  ]);
  const list = orders.map((o) => { const ls = lines.filter((l) => l.order_id === o.id); return { ...o, lines: ls, ...sums(ls) }; });
  return { orders: list, wip: list.filter((o) => !o.delivered_on).reduce((s, o) => s + o.cost, 0) };
}

export async function open(actor: Actor, input: Record<string, unknown>) {
  const customer = str(input, 'customer', { required: true, label: 'Kund', max: 200 });
  const reg = normReg(str(input, 'reg_no', { required: true, label: 'Registreringsnummer', max: 12 }));
  if (!validReg(reg)) throw new ValidationError('Ogiltigt registreringsnummer');
  const complaint = str(input, 'complaint', { max: 500 }); const d = past(input, 'opened_on', 'Datum');
  const warranty = str(input, 'warranty') === 'on' || str(input, 'warranty') === '1';
  const [r] = await sql<{ id: number }[]>`INSERT INTO workshop_orders (company_id, customer, reg_no, complaint, opened_on, warranty) VALUES (${actor.companyId}, ${customer}, ${reg}, ${complaint}, ${d}, ${warranty}) RETURNING id`;
  await auditBy(sql, actor, 'create', 'workshop_order', r.id, { warranty });
}

const lock = async (tx: Tx, actor: Actor, id: number) => {
  const [o] = await tx<Order[]>`SELECT ${ORD} FROM workshop_orders WHERE id = ${id} AND company_id = ${actor.companyId} FOR UPDATE`;
  if (!o) throw new NotFoundError('Arbetsordern');
  if (o.delivered_on) throw new ConflictError('Bilen är redan utlämnad');
  return o;
};

/** Rad på arbetsordern. Reservdelar flyttas från lagret till pågående arbete. */
export async function addLine(actor: Actor, id: number, input: Record<string, unknown>) {
  const kind = str(input, 'kind');
  if (kind !== 'labour' && kind !== 'parts') throw new ValidationError('Välj arbete eller reservdel');
  const description = str(input, 'description', { required: true, label: 'Beskrivning', max: 200 });
  const amount = amt(input, 'amount', 'priset exklusive moms'); const cost = kind === 'parts' ? amt(input, 'cost', 'inköpspriset', false) : 0;
  const d = past(input, 'date', 'Datum');
  return sql.begin(async (tx) => {
    const o = await lock(tx, actor, id);
    if (o.finished_on) throw new ConflictError('Arbetsordern är redan markerad som färdig');
    if (d < o.opened_on) throw new ValidationError('Datum före arbetsorderns start');
    const [l] = await tx<{ id: number }[]>`INSERT INTO workshop_order_lines (company_id, order_id, kind, description, amount, cost, used_on) VALUES (${actor.companyId}, ${id}, ${kind}, ${description}, ${amount}, ${cost}, ${d}) RETURNING id`;
    if (cost > 0) {
      const lines = partsUseLines(cost);
      await ensure(tx, actor.companyId, lines);
      const v = await createVoucher(tx, { actor, date: d, description: `Reservdel till arbetsorder ${o.reg_no}: ${description}`, lines: fromSigned(lines), sourceType: 'workshop_parts', sourceId: l.id });
      await tx`UPDATE workshop_order_lines SET voucher_id = ${v.id} WHERE id = ${l.id}`;
    }
    await auditBy(tx, actor, 'add_line', 'workshop_order', id, { kind, amount, cost });
  });
}

export async function finish(actor: Actor, id: number, input: Record<string, unknown>) {
  const d = past(input, 'date', 'Datum');
  return sql.begin(async (tx) => {
    const o = await lock(tx, actor, id);
    if (o.finished_on) throw new ConflictError('Arbetsordern är redan färdig');
    const [{ n, last }] = await tx<{ n: number; last: string | null }[]>`SELECT count(*)::int AS n, to_char(max(used_on),'YYYY-MM-DD') AS last FROM workshop_order_lines WHERE order_id = ${id}`;
    if (!n) throw new ValidationError('Arbetsordern har inga rader');
    if (last && d < last) throw new ValidationError('Datum före sista raden på arbetsordern');
    if (d < o.opened_on) throw new ValidationError('Datum före arbetsorderns start');
    await tx`UPDATE workshop_orders SET finished_on = ${d} WHERE id = ${id}`;
    await auditBy(tx, actor, 'finish', 'workshop_order', id, {});
  });
}

/** Utlämning: faktura till kunden (eller tillverkaren vid garanti) och det pågående arbetet kostnadsförs */
export async function deliver(actor: Actor, id: number, input: Record<string, unknown>) {
  const d = past(input, 'date', 'Datum');
  return sql.begin(async (tx) => {
    const o = await lock(tx, actor, id);
    if (!o.finished_on) throw new ValidationError('Bilen kan inte lämnas ut innan arbetsordern är färdig');
    if (d < o.finished_on) throw new ValidationError('Datum före färdigmarkeringen');
    const ls = await tx<Line[]>`SELECT id, order_id, kind, description, amount::float8 AS amount, cost::float8 AS cost, to_char(used_on,'YYYY-MM-DD') AS used_on FROM workshop_order_lines WHERE order_id = ${id}`;
    const r = deliverLines({ ...sums(ls), warranty: o.warranty });
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `${o.warranty ? 'Garantiarbete' : 'Verkstadsfaktura'} ${o.reg_no}: ${o.customer}`, lines: fromSigned(r.lines), sourceType: 'workshop_delivery', sourceId: id });
    await tx`UPDATE workshop_orders SET delivered_on = ${d}, voucher_id = ${v.id} WHERE id = ${id}`;
    await auditBy(tx, actor, 'deliver', 'workshop_order', id, { total: r.total, warranty: o.warranty });
    return r.total;
  });
}

/** Att göra: färdiga bilar som inte lämnats ut och fakturerats */
export async function todoCount(companyId: number) {
  const [r] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM workshop_orders WHERE company_id = ${companyId} AND finished_on IS NOT NULL AND delivered_on IS NULL`;
  return r.n;
}
