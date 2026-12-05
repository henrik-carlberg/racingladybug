import 'server-only';
import { sql, type Tx } from '@/lib/db';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors';
import { auditBy } from '@/lib/server/audit';
import { createVoucher } from '@/lib/server/ledger';
import { fromSigned } from '@/lib/ledger-lines';
import { parseAmount } from '@/lib/money';
import { addDays, today } from '@/lib/format';
import { date, int, optInt, str } from './input';
import type { Actor } from './actor';
import { ACCOUNTS, KIND_LABELS, UNPAID_WARN_DAYS, depositReturnLines, earnedBy, invoiceLines, paidLines, periodizeLines, queueLines, seasonEnd, seasonStart, type Kind } from '@/lib/marina';

const NAMES: Record<number, string> = { [ACCOUNTS.receivable]: 'Kundfordringar', [ACCOUNTS.income]: 'Båtplatsavgifter, 25 % moms', [ACCOUNTS.deferred]: 'Förutbetalda båtplatsavgifter', [ACCOUNTS.outVat]: 'Utgående moms 25 %', [ACCOUNTS.deposit]: 'Depositioner båtplatser' };
const ensure = async (tx: Tx, companyId: number, lines: { account: number }[]) => { for (const l of lines) if (NAMES[l.account]) await tx`INSERT INTO accounts (company_id, number, name) VALUES (${companyId}, ${l.account}, ${NAMES[l.account]}) ON CONFLICT DO NOTHING`; };
const bankOf = (input: Record<string, unknown>) => { const b = int(input, 'bank_account', 'Bankkonto'); if (b < 1900 || b > 1999) throw new ValidationError('Välj ett bankkonto (19xx)'); return b; };
const seasonOf = (input: Record<string, unknown>) => { const s = int(input, 'season', 'Säsong'); if (s < 2000 || s > 2100) throw new ValidationError('Ogiltig säsong'); return s; };

type Lease = { id: number; berth_id: number; code: string; kind: Kind; season: number; tenant: string; net: number; vat: number; deposit: number; invoiced_on: string; paid_on: string | null; recognized: number; deposit_returned_on: string | null; voucher_id: number | null };
const LEASE = sql`l.id, l.berth_id, b.code, b.kind, l.season, l.tenant, l.net::float8 AS net, l.vat::float8 AS vat, l.deposit::float8 AS deposit, to_char(l.invoiced_on,'YYYY-MM-DD') AS invoiced_on, to_char(l.paid_on,'YYYY-MM-DD') AS paid_on,
  l.recognized::float8 AS recognized, to_char(l.deposit_returned_on,'YYYY-MM-DD') AS deposit_returned_on, l.voucher_id`;

export async function overview(companyId: number, season: number) {
  const [berths, leases, queue] = await Promise.all([
    sql<{ id: number; code: string; kind: Kind; length_dm: number | null; price: number }[]>`SELECT id, code, kind, length_dm, price::float8 AS price FROM berths WHERE company_id = ${companyId} ORDER BY code`,
    sql<Lease[]>`SELECT ${LEASE} FROM berth_leases l JOIN berths b ON b.id = l.berth_id WHERE l.company_id = ${companyId} ORDER BY l.season DESC, b.code`,
    sql<{ id: number; name: string; joined_on: string; last_paid_year: number | null }[]>`SELECT id, name, to_char(joined_on,'YYYY-MM-DD') AS joined_on, last_paid_year FROM marina_queue WHERE company_id = ${companyId} ORDER BY joined_on, id`,
  ]);
  const t = today(), warn = addDays(t, UNPAID_WARN_DAYS);
  const rows = leases.map((l) => ({ ...l, start: seasonStart(l.kind, l.season), earned: earnedBy({ kind: l.kind, season: l.season, net: l.net, date: t }),
    unpaidSoon: !l.paid_on && seasonStart(l.kind, l.season) <= warn && seasonEnd(l.kind, l.season) >= t }));
  return {
    berths: berths.map((b) => ({ ...b, label: KIND_LABELS[b.kind], lease: rows.find((l) => l.berth_id === b.id && l.season === season) ?? null })),
    leases: rows, queue, deferred: rows.reduce((s, l) => s + l.net - l.recognized, 0),
    deposits: rows.filter((l) => !l.deposit_returned_on).reduce((s, l) => s + l.deposit, 0),
  };
}

export async function addBerth(actor: Actor, input: Record<string, unknown>) {
  const code = str(input, 'code', { required: true, label: 'Plats', max: 40 });
  const kind = str(input, 'kind') as Kind;
  if (!['summer', 'winter'].includes(kind)) throw new ValidationError('Välj typ');
  const length = optInt(input, 'length_dm', 'Längd');
  const price = parseAmount(str(input, 'price'));
  if (price == null || price <= 0) throw new ValidationError('Ange säsongsavgiften utan moms');
  const r = await sql<{ id: number }[]>`INSERT INTO berths (company_id, code, kind, length_dm, price) VALUES (${actor.companyId}, ${code}, ${kind}, ${length}, ${price}) ON CONFLICT (company_id, code) DO NOTHING RETURNING id`;
  if (!r.length) throw new ConflictError('Platsen finns redan');
  await auditBy(sql, actor, 'create', 'berth', r[0].id, { kind, price });
}

/** Säsongsfaktura: avgiften är förutbetald intäkt tills säsongens månader passerat */
export async function invoice(actor: Actor, berthId: number, input: Record<string, unknown>) {
  const season = seasonOf(input);
  const tenant = str(input, 'tenant', { required: true, label: 'Hyresgäst', max: 200 });
  const d = date(input, 'date', 'Fakturadatum');
  const deposit = str(input, 'deposit') ? parseAmount(str(input, 'deposit')) : 0;
  if (deposit == null || deposit < 0) throw new ValidationError('Ogiltig deposition');
  return sql.begin(async (tx) => {
    const [b] = await tx<{ code: string; kind: Kind; price: number }[]>`SELECT code, kind, price::float8 AS price FROM berths WHERE id = ${berthId} AND company_id = ${actor.companyId} FOR UPDATE`;
    if (!b) throw new NotFoundError('Platsen');
    if (d > seasonEnd(b.kind, season)) throw new ValidationError('Säsongen är redan slut');
    const r = invoiceLines({ net: b.price, deposit });
    const ins = await tx<{ id: number }[]>`INSERT INTO berth_leases (company_id, berth_id, season, tenant, net, vat, deposit, invoiced_on) VALUES (${actor.companyId}, ${berthId}, ${season}, ${tenant}, ${b.price}, ${r.vat}, ${deposit}, ${d})
      ON CONFLICT (berth_id, season) DO NOTHING RETURNING id`;
    if (!ins.length) throw new ConflictError('Platsen är redan uthyrd den säsongen');
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `Båtplats ${b.code} säsong ${season}: ${tenant}`, lines: fromSigned(r.lines), sourceType: 'berth_lease', sourceId: ins[0].id });
    await tx`UPDATE berth_leases SET voucher_id = ${v.id} WHERE id = ${ins[0].id}`;
    await auditBy(tx, actor, 'invoice', 'berth', berthId, { season, total: r.total });
    return { total: r.total, vat: r.vat };
  });
}

const lockLease = async (tx: Tx, actor: Actor, id: number) => {
  const [l] = await tx<Lease[]>`SELECT ${LEASE} FROM berth_leases l JOIN berths b ON b.id = l.berth_id WHERE l.id = ${id} AND l.company_id = ${actor.companyId} FOR UPDATE OF l`;
  if (!l) throw new NotFoundError('Uthyrningen');
  return l;
};

export async function markPaid(actor: Actor, leaseId: number, input: Record<string, unknown>) {
  const d = date(input, 'date', 'Datum'); const bank = bankOf(input);
  return sql.begin(async (tx) => {
    const l = await lockLease(tx, actor, leaseId);
    if (l.paid_on) throw new ConflictError('Avgiften är redan betald');
    if (d < l.invoiced_on) throw new ValidationError('Datum före fakturan');
    const total = l.net + l.vat + l.deposit;
    const lines = paidLines(total, bank);
    await ensure(tx, actor.companyId, lines);
    await createVoucher(tx, { actor, date: d, description: `Inbetalning båtplats ${l.code} säsong ${l.season}`, lines: fromSigned(lines), sourceType: 'berth_payment', sourceId: leaseId });
    await tx`UPDATE berth_leases SET paid_on = ${d} WHERE id = ${leaseId}`;
    await auditBy(tx, actor, 'paid', 'berth_lease', leaseId, { total });
    return total;
  });
}

/** Intäktsför avslutade säsongsmånader (bara mellanskillnaden mot det som redan intäktsförts) */
export async function periodize(actor: Actor, leaseId: number, input: Record<string, unknown>) {
  const d = date(input, 'date', 'Datum');
  if (d > today()) throw new ValidationError('Intäkten kan inte föras före säsongsmånaderna');
  return sql.begin(async (tx) => {
    const l = await lockLease(tx, actor, leaseId);
    const target = earnedBy({ kind: l.kind, season: l.season, net: l.net, date: d });
    const diff = target - l.recognized;
    if (diff <= 0) throw new ValidationError('Inga nya säsongsmånader att intäktsföra');
    const lines = periodizeLines(diff);
    await ensure(tx, actor.companyId, lines);
    await createVoucher(tx, { actor, date: d, description: `Periodisering båtplats ${l.code} säsong ${l.season}`, lines: fromSigned(lines), sourceType: 'berth_periodize', sourceId: leaseId });
    await tx`UPDATE berth_leases SET recognized = ${target} WHERE id = ${leaseId}`;
    await auditBy(tx, actor, 'periodize', 'berth_lease', leaseId, { diff });
    return diff;
  });
}

export async function returnDeposit(actor: Actor, leaseId: number, input: Record<string, unknown>) {
  const d = date(input, 'date', 'Datum'); const bank = bankOf(input);
  return sql.begin(async (tx) => {
    const l = await lockLease(tx, actor, leaseId);
    if (!l.deposit) throw new ValidationError('Ingen deposition');
    if (l.deposit_returned_on) throw new ConflictError('Depositionen är redan återbetald');
    if (!l.paid_on) throw new ValidationError('Avgiften och depositionen är inte betalda');
    if (d < l.paid_on) throw new ValidationError('Datum före inbetalningen');
    const lines = depositReturnLines(l.deposit, bank);
    await ensure(tx, actor.companyId, lines);
    await createVoucher(tx, { actor, date: d, description: `Återbetald deposition båtplats ${l.code}`, lines: fromSigned(lines), sourceType: 'berth_deposit', sourceId: leaseId });
    await tx`UPDATE berth_leases SET deposit_returned_on = ${d} WHERE id = ${leaseId}`;
    await auditBy(tx, actor, 'deposit_return', 'berth_lease', leaseId, { deposit: l.deposit });
    return l.deposit;
  });
}

export async function joinQueue(actor: Actor, input: Record<string, unknown>) {
  const name = str(input, 'name', { required: true, label: 'Namn', max: 200 });
  const joined = date(input, 'joined_on', 'Datum');
  const [r] = await sql<{ id: number }[]>`INSERT INTO marina_queue (company_id, name, joined_on) VALUES (${actor.companyId}, ${name}, ${joined}) RETURNING id`;
  await auditBy(sql, actor, 'create', 'marina_queue', r.id, {});
}

/** Årlig köavgift */
export async function queueFee(actor: Actor, queueId: number, input: Record<string, unknown>) {
  const amount = parseAmount(str(input, 'amount'));
  if (amount == null || amount <= 0) throw new ValidationError('Ange köavgiften');
  const d = date(input, 'date', 'Datum'); const bank = bankOf(input);
  const year = Number(d.slice(0, 4));
  return sql.begin(async (tx) => {
    const [q] = await tx<{ name: string; last_paid_year: number | null }[]>`SELECT name, last_paid_year FROM marina_queue WHERE id = ${queueId} AND company_id = ${actor.companyId} FOR UPDATE`;
    if (!q) throw new NotFoundError('Köplatsen');
    if (q.last_paid_year != null && q.last_paid_year >= year) throw new ConflictError(`Köavgiften för ${year} är redan betald`);
    const r = queueLines(amount, bank);
    await ensure(tx, actor.companyId, r.lines);
    await createVoucher(tx, { actor, date: d, description: `Köavgift båtplats ${year}: ${q.name}`, lines: fromSigned(r.lines), sourceType: 'marina_queue', sourceId: queueId });
    await tx`UPDATE marina_queue SET last_paid_year = ${year} WHERE id = ${queueId}`;
    await auditBy(tx, actor, 'fee', 'marina_queue', queueId, { amount });
    return r.vat;
  });
}

/** Att göra: obetalda platser när säsongen börjar inom 30 dagar eller redan pågår */
export async function todoCount(companyId: number) {
  const o = await overview(companyId, Number(today().slice(0, 4)));
  return o.leases.filter((l) => l.unpaidSoon).length;
}
