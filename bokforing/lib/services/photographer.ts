import 'server-only';
import { sql, type Tx } from '@/lib/db';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors';
import { auditBy } from '@/lib/server/audit';
import { createVoucher } from '@/lib/server/ledger';
import { fromSigned } from '@/lib/ledger-lines';
import { parseAmount } from '@/lib/money';
import { today } from '@/lib/format';
import { date, int, str } from './input';
import type { Actor } from './actor';
import { ACCOUNTS, deliverLines, depositLines, licenceLines, licenceRate, licenceRecognizeLines, periodEnd, saleLines, slice } from '@/lib/photographer';

const NAMES: Record<number, string> = { [ACCOUNTS.assignment]: 'Fotouppdrag, 25 % moms', [ACCOUNTS.art]: 'Konstfotografier, 12 % moms', [ACCOUNTS.licence]: 'Bildlicenser, 6 % moms', [ACCOUNTS.licenceAd]: 'Bildlicenser reklam, 25 % moms',
  [ACCOUNTS.rental]: 'Uthyrning fotoutrustning, 25 % moms', [ACCOUNTS.deposit]: 'Handpenningar fotouppdrag', [ACCOUNTS.licenceDeferred]: 'Förutbetalda licensintäkter', [ACCOUNTS.vat25]: 'Utgående moms 25 %',
  [ACCOUNTS.vat12]: 'Utgående moms 12 %', [ACCOUNTS.vat6]: 'Utgående moms 6 %', [ACCOUNTS.receivable]: 'Kundfordringar' };
const ensure = async (tx: Tx, companyId: number, lines: { account: number }[]) => { for (const l of lines) if (NAMES[l.account]) await tx`INSERT INTO accounts (company_id, number, name) VALUES (${companyId}, ${l.account}, ${NAMES[l.account]}) ON CONFLICT DO NOTHING`; };
const bankOf = (input: Record<string, unknown>) => { const b = int(input, 'bank_account', 'Bankkonto'); if (b < 1900 || b > 1999) throw new ValidationError('Välj ett bankkonto (19xx)'); return b; };
const amt = (input: Record<string, unknown>, k: string, label: string, required = true) => { const s = str(input, k); if (!s) { if (required) throw new ValidationError(`Ange ${label}`); return 0; } const a = parseAmount(s); if (a == null || a < 0 || (required && a === 0)) throw new ValidationError(`Ogiltigt belopp: ${label}`); return a; };
const past = (input: Record<string, unknown>, k: string, label: string) => { const d = date(input, k, label); if (d > today()) throw new ValidationError('Datum framåt i tiden'); return d; };

type Assignment = { id: number; customer: string; title: string; shoot_on: string; net: number; deposit: number; delivered_on: string | null };
const ASG = sql`id, customer, title, to_char(shoot_on,'YYYY-MM-DD') AS shoot_on, net::float8 AS net, deposit::float8 AS deposit, to_char(delivered_on,'YYYY-MM-DD') AS delivered_on`;
type Licence = { id: number; customer: string; title: string; advertising: boolean; start_on: string; months: number; net: number; recognized: number };
const LIC = sql`id, customer, title, advertising, to_char(start_on,'YYYY-MM-DD') AS start_on, months, net::float8 AS net, recognized`;

export async function overview(companyId: number) {
  const [assignments, licences, sales] = await Promise.all([
    sql<Assignment[]>`SELECT ${ASG} FROM photo_assignments WHERE company_id = ${companyId} ORDER BY (delivered_on IS NULL) DESC, shoot_on DESC, id DESC LIMIT 200`,
    sql<Licence[]>`SELECT ${LIC} FROM photo_licences WHERE company_id = ${companyId} ORDER BY (recognized < months) DESC, start_on DESC, id DESC LIMIT 200`,
    sql<{ id: number; kind: string; day: string; description: string; gross: number }[]>`SELECT id, kind, to_char(day,'YYYY-MM-DD') AS day, description, gross::float8 AS gross FROM photo_sales WHERE company_id = ${companyId} ORDER BY day DESC, id DESC LIMIT 30`,
  ]);
  const t = today();
  const lic = licences.map((l) => {
    const next = l.recognized < l.months ? periodEnd(l.start_on, l.recognized) : null;
    const done = Array.from({ length: l.recognized }, (_, i) => slice(l.net, l.months, i)).reduce((a, b) => a + b, 0);
    return { ...l, next, due: !!next && next <= t, nextAmount: next ? slice(l.net, l.months, l.recognized) : 0, left: l.net - done };
  });
  return { assignments, licences: lic, sales, deposits: assignments.filter((a) => !a.delivered_on).reduce((s, a) => s + a.deposit, 0), deferred: lic.reduce((s, l) => s + l.left, 0) };
}

export async function addAssignment(actor: Actor, input: Record<string, unknown>) {
  const customer = str(input, 'customer', { required: true, label: 'Kund', max: 200 }); const title = str(input, 'title', { required: true, label: 'Uppdrag', max: 200 });
  const shoot = date(input, 'shoot_on', 'Fotodatum'); const net = amt(input, 'net', 'priset exklusive moms'); const deposit = amt(input, 'deposit', 'handpenningen', false);
  if (deposit > net + Math.round(net * 25 / 100)) throw new ValidationError('Handpenningen kan inte vara större än priset inklusive moms');
  const d = today();
  return sql.begin(async (tx) => {
    const [row] = await tx<{ id: number }[]>`INSERT INTO photo_assignments (company_id, customer, title, shoot_on, net, deposit) VALUES (${actor.companyId}, ${customer}, ${title}, ${shoot}, ${net}, ${deposit}) RETURNING id`;
    let vat = 0;
    if (deposit) {
      const r = depositLines(deposit, bankOf(input)); vat = r.vat;
      await ensure(tx, actor.companyId, r.lines);
      const v = await createVoucher(tx, { actor, date: d, description: `Handpenning fotouppdrag: ${title}`, lines: fromSigned(r.lines), sourceType: 'photo_deposit', sourceId: row.id });
      await tx`UPDATE photo_assignments SET voucher_id = ${v.id} WHERE id = ${row.id}`;
    }
    await auditBy(tx, actor, 'create', 'photo_assignment', row.id, { net, deposit });
    return vat;
  });
}

/** Leverans: faktura på priset minus handpenningen */
export async function deliver(actor: Actor, id: number, input: Record<string, unknown>) {
  const d = past(input, 'date', 'Datum');
  return sql.begin(async (tx) => {
    const [a] = await tx<Assignment[]>`SELECT ${ASG} FROM photo_assignments WHERE id = ${id} AND company_id = ${actor.companyId} FOR UPDATE`;
    if (!a) throw new NotFoundError('Uppdraget');
    if (a.delivered_on) throw new ConflictError('Uppdraget är redan levererat');
    if (d < a.shoot_on) throw new ValidationError('Leverans före fotodatum');
    const r = deliverLines({ net: a.net, deposit: a.deposit });
    await ensure(tx, actor.companyId, r.lines);
    await createVoucher(tx, { actor, date: d, description: `Levererat fotouppdrag: ${a.title}`, lines: fromSigned(r.lines), sourceType: 'photo_delivery', sourceId: id });
    await tx`UPDATE photo_assignments SET delivered_on = ${d} WHERE id = ${id}`;
    await auditBy(tx, actor, 'deliver', 'photo_assignment', id, {});
    return r.due;
  });
}

export async function addLicence(actor: Actor, input: Record<string, unknown>) {
  const customer = str(input, 'customer', { required: true, label: 'Kund', max: 200 }); const title = str(input, 'title', { required: true, label: 'Bilder', max: 200 });
  const advertising = str(input, 'advertising') === 'on' || str(input, 'advertising') === '1';
  const start = past(input, 'start_on', 'Startdatum'); const months = int(input, 'months', 'Antal månader');
  if (months < 1 || months > 60) throw new ValidationError('Licenstiden ska vara 1–60 månader');
  const net = amt(input, 'net', 'licensavgiften exklusive moms');
  return sql.begin(async (tx) => {
    const [row] = await tx<{ id: number }[]>`INSERT INTO photo_licences (company_id, customer, title, advertising, start_on, months, net) VALUES (${actor.companyId}, ${customer}, ${title}, ${advertising}, ${start}, ${months}, ${net}) RETURNING id`;
    const r = licenceLines(net, advertising);
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: start, description: `Bildlicens ${months} mån (${licenceRate(advertising)} % moms): ${title}`, lines: fromSigned(r.lines), sourceType: 'photo_licence', sourceId: row.id });
    await tx`UPDATE photo_licences SET voucher_id = ${v.id} WHERE id = ${row.id}`;
    await auditBy(tx, actor, 'create', 'photo_licence', row.id, { net, advertising, months });
    return r.vat;
  });
}

export async function recognizeLicence(actor: Actor, id: number) {
  return sql.begin(async (tx) => {
    const [l] = await tx<Licence[]>`SELECT ${LIC} FROM photo_licences WHERE id = ${id} AND company_id = ${actor.companyId} FOR UPDATE`;
    if (!l) throw new NotFoundError('Licensen');
    if (l.recognized >= l.months) throw new ConflictError('Hela licensen är redan intäktsförd');
    const end = periodEnd(l.start_on, l.recognized);
    if (end > today()) throw new ValidationError(`Månaden är inte slut förrän ${end}`);
    const amount = slice(l.net, l.months, l.recognized);
    const lines = licenceRecognizeLines(amount, l.advertising);
    await ensure(tx, actor.companyId, lines);
    await createVoucher(tx, { actor, date: end, description: `Bildlicens månad ${l.recognized + 1} av ${l.months}: ${l.title}`, lines: fromSigned(lines), sourceType: 'photo_licence_recognize', sourceId: id });
    await tx`UPDATE photo_licences SET recognized = recognized + 1 WHERE id = ${id}`;
    await auditBy(tx, actor, 'recognize', 'photo_licence', id, { month: l.recognized + 1 });
    return amount;
  });
}

/** Kontantförsäljning: konstfotografi (12 %) eller uthyrning av utrustning (25 %) */
export async function addSale(actor: Actor, input: Record<string, unknown>) {
  const kind = str(input, 'kind');
  if (kind !== 'art' && kind !== 'rental') throw new ValidationError('Välj typ av försäljning');
  const d = past(input, 'day', 'Datum'); const description = str(input, 'description', { required: true, label: 'Beskrivning', max: 200 });
  const gross = amt(input, 'gross', 'beloppet inklusive moms'); const bank = bankOf(input);
  return sql.begin(async (tx) => {
    const [row] = await tx<{ id: number }[]>`INSERT INTO photo_sales (company_id, kind, day, description, gross) VALUES (${actor.companyId}, ${kind}, ${d}, ${description}, ${gross}) RETURNING id`;
    const r = saleLines(kind, gross, bank);
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `${kind === 'art' ? 'Konstfotografi' : 'Uthyrning utrustning'}: ${description}`, lines: fromSigned(r.lines), sourceType: 'photo_sale', sourceId: row.id });
    await tx`UPDATE photo_sales SET voucher_id = ${v.id} WHERE id = ${row.id}`;
    await auditBy(tx, actor, 'create', 'photo_sale', row.id, { kind, gross });
    return r.vat;
  });
}

/** Att göra: licensmånader som är slut men inte intäktsförda */
export async function todoCount(companyId: number) {
  const rows = await sql<{ start_on: string; recognized: number }[]>`SELECT to_char(start_on,'YYYY-MM-DD') AS start_on, recognized FROM photo_licences WHERE company_id = ${companyId} AND recognized < months`;
  const t = today();
  return rows.filter((r) => periodEnd(r.start_on, r.recognized) <= t).length;
}
