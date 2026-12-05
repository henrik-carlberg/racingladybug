import 'server-only';
import { sql, type Tx } from '@/lib/db';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors';
import { auditBy } from '@/lib/server/audit';
import { createVoucher } from '@/lib/server/ledger';
import { fromSigned } from '@/lib/ledger-lines';
import { parseAmount } from '@/lib/money';
import { addDays, today } from '@/lib/format';
import { date, int, str } from './input';
import type { Actor } from './actor';
import { ACCOUNTS, STALE_DAYS, refundLines, remainingValue, saleLines, slice, useLines } from '@/lib/driving-school';

const NAMES: Record<number, string> = { [ACCOUNTS.advance]: 'Förskott lektionspaket', [ACCOUNTS.sales]: 'Försäljning körlektioner, 25 % moms', [ACCOUNTS.outVat]: 'Utgående moms 25 %' };
const ensure = async (tx: Tx, companyId: number, lines: { account: number }[]) => { for (const l of lines) if (NAMES[l.account]) await tx`INSERT INTO accounts (company_id, number, name) VALUES (${companyId}, ${l.account}, ${NAMES[l.account]}) ON CONFLICT DO NOTHING`; };
const bankOf = (input: Record<string, unknown>) => { const b = int(input, 'bank_account', 'Bankkonto'); if (b < 1900 || b > 1999) throw new ValidationError('Välj ett bankkonto (19xx)'); return b; };

type Pkg = { id: number; student: string; lessons: number; price: number; net: number; sold_on: string; used: number; refunded: number; last_activity: string; voucher_id: number | null };
const COLS = sql`id, student, lessons, price::float8 AS price, net::float8 AS net, to_char(sold_on,'YYYY-MM-DD') AS sold_on, used, refunded, to_char(last_activity,'YYYY-MM-DD') AS last_activity, voucher_id`;

export async function overview(companyId: number) {
  const pkgs = await sql<Pkg[]>`SELECT ${COLS} FROM lesson_packages WHERE company_id = ${companyId} ORDER BY (used + refunded < lessons) DESC, sold_on DESC, id DESC LIMIT 500`;
  const stale = addDays(today(), -STALE_DAYS);
  const rows = pkgs.map((p) => { const left = p.lessons - p.used - p.refunded; return { ...p, left, value: remainingValue({ price: p.price, lessons: p.lessons, consumed: p.used + p.refunded }), stale: left > 0 && p.last_activity < stale }; });
  return { packages: rows, liability: rows.reduce((s, r) => s + r.value, 0), lessonsLeft: rows.reduce((s, r) => s + r.left, 0) };
}

export async function sell(actor: Actor, input: Record<string, unknown>) {
  const student = str(input, 'student', { required: true, label: 'Elev', max: 200 });
  const lessons = int(input, 'lessons', 'Antal lektioner');
  if (lessons < 1 || lessons > 200) throw new ValidationError('Antal lektioner 1–200');
  const price = parseAmount(str(input, 'price'));
  if (price == null || price <= 0) throw new ValidationError('Ange paketpriset');
  const sold = date(input, 'sold_on', 'Datum');
  const bank = bankOf(input);
  const r = saleLines(price, bank);
  return sql.begin(async (tx) => {
    const [p] = await tx<{ id: number }[]>`INSERT INTO lesson_packages (company_id, student, lessons, price, net, sold_on, last_activity) VALUES (${actor.companyId}, ${student}, ${lessons}, ${price}, ${r.net}, ${sold}, ${sold}) RETURNING id`;
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: sold, description: `Lektionspaket ${lessons} st: ${student}`, lines: fromSigned(r.lines), sourceType: 'lesson_package', sourceId: p.id });
    await tx`UPDATE lesson_packages SET voucher_id = ${v.id} WHERE id = ${p.id}`;
    await auditBy(tx, actor, 'create', 'lesson_package', p.id, { lessons, price });
    return { vat: r.vat, perLesson: Math.round(price / lessons) };
  });
}

const lock = async (tx: Tx, actor: Actor, id: number) => {
  const [p] = await tx<Pkg[]>`SELECT ${COLS} FROM lesson_packages WHERE id = ${id} AND company_id = ${actor.companyId} FOR UPDATE`;
  if (!p) throw new NotFoundError('Paketet');
  return p;
};
const countOf = (input: Record<string, unknown>, p: Pkg) => {
  const n = int(input, 'count', 'Antal');
  const left = p.lessons - p.used - p.refunded;
  if (n < 1) throw new ValidationError('Ange antal lektioner');
  if (n > left) throw new ConflictError(`Bara ${left} lektioner kvar i paketet`);
  return n;
};

/** Körda lektioner intäktsförs från förskottet */
export async function useLessons(actor: Actor, packageId: number, input: Record<string, unknown>) {
  const d = date(input, 'date', 'Datum');
  return sql.begin(async (tx) => {
    const p = await lock(tx, actor, packageId);
    const n = countOf(input, p);
    if (d < p.sold_on) throw new ValidationError('Datum före köpet');
    const amount = slice(p.net, p.lessons, p.used + p.refunded, n);
    const [e] = await tx<{ id: number }[]>`INSERT INTO lesson_events (company_id, package_id, kind, count, amount, happened_on) VALUES (${actor.companyId}, ${packageId}, 'used', ${n}, ${amount}, ${d}) RETURNING id`;
    if (amount) {
      const l = useLines(amount);
      await ensure(tx, actor.companyId, l);
      const v = await createVoucher(tx, { actor, date: d, description: `Körda lektioner ${n} st: ${p.student}`, lines: fromSigned(l), sourceType: 'lesson_event', sourceId: e.id });
      await tx`UPDATE lesson_events SET voucher_id = ${v.id} WHERE id = ${e.id}`;
    }
    await tx`UPDATE lesson_packages SET used = used + ${n}, last_activity = GREATEST(last_activity, ${d}::date) WHERE id = ${packageId}`;
    await auditBy(tx, actor, 'use', 'lesson_package', packageId, { count: n, amount });
    return { amount, left: p.lessons - p.used - p.refunded - n };
  });
}

/** Återbetalning av oanvända lektioner – momsen krediteras */
export async function refund(actor: Actor, packageId: number, input: Record<string, unknown>) {
  const d = date(input, 'date', 'Datum'); const bank = bankOf(input);
  return sql.begin(async (tx) => {
    const p = await lock(tx, actor, packageId);
    const n = countOf(input, p);
    if (d < p.sold_on) throw new ValidationError('Datum före köpet');
    const r = refundLines({ net: p.net, vat: p.price - p.net, lessons: p.lessons, consumed: p.used + p.refunded, count: n, bank });
    const [e] = await tx<{ id: number }[]>`INSERT INTO lesson_events (company_id, package_id, kind, count, amount, happened_on) VALUES (${actor.companyId}, ${packageId}, 'refund', ${n}, ${r.total}, ${d}) RETURNING id`;
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `Återbetalning ${n} lektioner: ${p.student}`, lines: fromSigned(r.lines), sourceType: 'lesson_event', sourceId: e.id });
    await tx`UPDATE lesson_events SET voucher_id = ${v.id} WHERE id = ${e.id}`;
    await tx`UPDATE lesson_packages SET refunded = refunded + ${n}, last_activity = GREATEST(last_activity, ${d}::date) WHERE id = ${packageId}`;
    await auditBy(tx, actor, 'refund', 'lesson_package', packageId, { count: n, total: r.total });
    return r;
  });
}

/** Att göra: paket med lektioner kvar som inte rörts på ett halvår */
export async function todoCount(companyId: number) {
  const [r] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM lesson_packages WHERE company_id = ${companyId} AND used + refunded < lessons AND last_activity < ${addDays(today(), -STALE_DAYS)}`;
  return r.n;
}
