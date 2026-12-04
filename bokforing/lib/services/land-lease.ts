import 'server-only';
import { sql } from '@/lib/db';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors';
import { auditBy } from '@/lib/server/audit';
import { createVoucher } from '@/lib/server/ledger';
import { fromSigned } from '@/lib/ledger-lines';
import { parseAmount } from '@/lib/money';
import { today } from '@/lib/format';
import { bool, date, int, optInt, str } from './input';
import type { Actor } from './actor';
import { ACCOUNTS, DIRECTION_LABELS, KIND_LABELS, account, indexed, noticeDeadline, periodizeLines, yearLines, years, type Direction, type Kind } from '@/lib/land-lease';

type Lease = { id: number; direction: Direction; kind: Kind; counterparty: string; description: string; annual_fee: number; index_base: number | null; start_on: string; end_on: string };
const NOTICE_WARN_DAYS = 60;

export async function overview(companyId: number) {
  const [leases, yrs] = await Promise.all([
    sql<Lease[]>`SELECT id, direction, kind, counterparty, description, annual_fee::float8 AS annual_fee, index_base::float8 AS index_base, to_char(start_on,'YYYY-MM-DD') AS start_on, to_char(end_on,'YYYY-MM-DD') AS end_on
      FROM land_leases WHERE company_id = ${companyId} ORDER BY end_on, id`,
    sql<{ lease_id: number; year: number; net: number; vat: number; index_value: number | null; paid_on: string; prepaid: boolean; voucher_id: number | null; periodized_voucher_id: number | null }[]>`
      SELECT lease_id, year, net::float8 AS net, vat::float8 AS vat, index_value::float8 AS index_value, to_char(paid_on,'YYYY-MM-DD') AS paid_on, prepaid, voucher_id, periodized_voucher_id
      FROM lease_years WHERE company_id = ${companyId} ORDER BY year`,
  ]);
  const t = today(), year = Number(t.slice(0, 4));
  const soon = new Date(Date.parse(t) + NOTICE_WARN_DAYS * 864e5).toISOString().slice(0, 10);
  return {
    leases: leases.map((l) => {
      const booked = yrs.filter((y) => y.lease_id === l.id);
      const deadline = noticeDeadline(l.kind, l.end_on);
      const open = years(l.start_on, l.end_on).filter((y) => !booked.some((b) => b.year === y));
      return { ...l, label: KIND_LABELS[l.kind], dirLabel: DIRECTION_LABELS[l.direction], booked, deadline, noticeSoon: deadline >= t && deadline <= soon, nextYear: open[0] ?? null,
        toPeriodize: booked.filter((b) => b.prepaid && !b.periodized_voucher_id && b.year <= year).map((b) => b.year) };
    }),
  };
}

export async function addLease(actor: Actor, input: Record<string, unknown>) {
  const direction = str(input, 'direction') as Direction, kind = str(input, 'kind') as Kind;
  if (!['out', 'in'].includes(direction)) throw new ValidationError('Välj ut- eller inarrendering');
  if (!['farm', 'hunting', 'other'].includes(kind)) throw new ValidationError('Välj typ av avtal');
  const counterparty = str(input, 'counterparty', { required: true, label: 'Motpart', max: 200 });
  const fee = parseAmount(str(input, 'annual_fee'));
  if (fee == null || fee <= 0) throw new ValidationError('Ange årsavgiften');
  const ix = str(input, 'index_base') ? Number(str(input, 'index_base').replace(',', '.')) : null;
  if (ix != null && (!Number.isFinite(ix) || ix <= 0 || ix > 100000)) throw new ValidationError('Ogiltigt basindex');
  const start = date(input, 'start_on', 'Från'), end = date(input, 'end_on', 'Till');
  if (end < start) throw new ValidationError('Slutdatum före startdatum');
  if (Number(end.slice(0, 4)) - Number(start.slice(0, 4)) > 50) throw new ValidationError('Avtalet får omfatta högst 50 år');
  const [r] = await sql<{ id: number }[]>`INSERT INTO land_leases (company_id, direction, kind, counterparty, description, annual_fee, index_base, start_on, end_on)
    VALUES (${actor.companyId}, ${direction}, ${kind}, ${counterparty}, ${str(input, 'description', { max: 500 })}, ${fee}, ${ix}, ${start}, ${end}) RETURNING id`;
  await auditBy(sql, actor, 'create', 'land_lease', r.id, { direction, kind, fee });
  return noticeDeadline(kind, end);
}

const NAMES: Record<number, string> = { [ACCOUNTS.income]: 'Hyresintäkter (arrende)', [ACCOUNTS.hunting]: 'Upplåtelse av jakträtt, 25 % moms', [ACCOUNTS.cost]: 'Arrende mark', [ACCOUNTS.huntingCost]: 'Övriga externa kostnader (jakträtt)',
  [ACCOUNTS.outVat]: 'Utgående moms 25 %', [ACCOUNTS.inVat]: 'Ingående moms', [ACCOUNTS.prepaidIncome]: 'Förutbetalda intäkter', [ACCOUNTS.prepaidCost]: 'Förutbetalda kostnader' };

export async function bookYear(actor: Actor, leaseId: number, input: Record<string, unknown>) {
  const year = int(input, 'year', 'År');
  const paid = date(input, 'paid_on', 'Betalt');
  const bank = int(input, 'bank_account', 'Bankkonto');
  if (bank < 1900 || bank > 1999) throw new ValidationError('Välj ett bankkonto (19xx)');
  const ixv = str(input, 'index_value') ? Number(str(input, 'index_value').replace(',', '.')) : null;
  if (ixv != null && (!Number.isFinite(ixv) || ixv <= 0 || ixv > 100000)) throw new ValidationError('Ogiltigt index');
  return sql.begin(async (tx) => {
    const [l] = await tx<Lease[]>`SELECT id, direction, kind, counterparty, annual_fee::float8 AS annual_fee, index_base::float8 AS index_base, to_char(start_on,'YYYY-MM-DD') AS start_on, to_char(end_on,'YYYY-MM-DD') AS end_on
      FROM land_leases WHERE id = ${leaseId} AND company_id = ${actor.companyId} FOR UPDATE`;
    if (!l) throw new NotFoundError('Avtalet');
    if (!years(l.start_on, l.end_on).includes(year)) throw new ValidationError('Året ligger utanför avtalstiden');
    if (l.index_base && !ixv) throw new ValidationError('Ange årets index för uppräkningen');
    const [dup] = await tx`SELECT 1 FROM lease_years WHERE lease_id = ${leaseId} AND year = ${year}`;
    if (dup) throw new ConflictError('Året är redan bokfört');
    const net = indexed(l.annual_fee, l.index_base, ixv), prepaid = paid < `${year}-01-01`;
    const r = yearLines({ direction: l.direction, kind: l.kind, net, prepaid, bank });
    for (const x of r.lines) if (NAMES[x.account]) await tx`INSERT INTO accounts (company_id, number, name) VALUES (${actor.companyId}, ${x.account}, ${NAMES[x.account]}) ON CONFLICT DO NOTHING`;
    const v = await createVoucher(tx, { actor, date: paid, description: `${KIND_LABELS[l.kind]} ${year} ${l.counterparty}${prepaid ? ' (förskott)' : ''}`, lines: fromSigned(r.lines), sourceType: 'land_lease', sourceId: leaseId });
    await tx`INSERT INTO lease_years (company_id, lease_id, year, net, vat, index_value, paid_on, prepaid, voucher_id) VALUES (${actor.companyId}, ${leaseId}, ${year}, ${net}, ${r.vat}, ${ixv}, ${paid}, ${prepaid}, ${v.id})`;
    await auditBy(tx, actor, 'book_year', 'land_lease', leaseId, { year, net, prepaid });
    return { net, vat: r.vat, prepaid };
  });
}

export async function periodize(actor: Actor, leaseId: number, year: number, input: Record<string, unknown>) {
  const d = date(input, 'date', 'Datum');
  if (d < `${year}-01-01`) throw new ValidationError('Förskottet periodiseras när avtalsåret har börjat');
  return sql.begin(async (tx) => {
    const [y] = await tx<{ net: number; prepaid: boolean; periodized_voucher_id: number | null; direction: Direction; kind: Kind; counterparty: string }[]>`
      SELECT y.net::float8 AS net, y.prepaid, y.periodized_voucher_id, l.direction, l.kind, l.counterparty FROM lease_years y JOIN land_leases l ON l.id = y.lease_id
      WHERE y.lease_id = ${leaseId} AND y.year = ${year} AND l.company_id = ${actor.companyId} FOR UPDATE OF y`;
    if (!y) throw new NotFoundError('Avtalsåret');
    if (!y.prepaid || y.periodized_voucher_id) throw new ConflictError('Det finns inget förskott att periodisera');
    const target = account(y.direction, y.kind);
    await tx`INSERT INTO accounts (company_id, number, name) VALUES (${actor.companyId}, ${target}, ${NAMES[target]}) ON CONFLICT DO NOTHING`;
    const v = await createVoucher(tx, { actor, date: d, description: `Periodisering förskott ${KIND_LABELS[y.kind].toLowerCase()} ${year} ${y.counterparty}`, lines: fromSigned(periodizeLines(y.direction, y.kind, y.net)), sourceType: 'land_lease', sourceId: leaseId });
    await tx`UPDATE lease_years SET periodized_voucher_id = ${v.id} WHERE lease_id = ${leaseId} AND year = ${year}`;
    await auditBy(tx, actor, 'periodize', 'land_lease', leaseId, { year });
    return y.net;
  });
}

/** Att göra: uppsägningstid som snart går ut och förskott som ska periodiseras */
export async function todoCount(companyId: number) {
  const o = await overview(companyId);
  return o.leases.filter((l) => l.noticeSoon).length + o.leases.reduce((s, l) => s + l.toPeriodize.length, 0);
}
