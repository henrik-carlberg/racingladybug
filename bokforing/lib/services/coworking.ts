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
import { ACCOUNTS, KINDS, costLines, meetingLines, parseHours, rentOf, taxedShare, type Kind } from '@/lib/coworking';

const NAMES: Record<number, string> = { [ACCOUNTS.desk]: 'Coworking, medlemskap och platser, 25 % moms', [ACCOUNTS.officeTaxed]: 'Lokalhyra med frivillig skattskyldighet, 25 % moms', [ACCOUNTS.officeExempt]: 'Lokalhyra, momsfri',
  [ACCOUNTS.meeting]: 'Mötesrum, 25 % moms', [ACCOUNTS.vat25]: 'Utgående moms 25 %', [ACCOUNTS.receivable]: 'Kundfordringar', [ACCOUNTS.cost]: 'Övriga lokalkostnader', [ACCOUNTS.inVat]: 'Ingående moms' };
const ensure = async (tx: Tx, companyId: number, lines: { account: number }[]) => { for (const l of lines) if (NAMES[l.account]) await tx`INSERT INTO accounts (company_id, number, name) VALUES (${companyId}, ${l.account}, ${NAMES[l.account]}) ON CONFLICT DO NOTHING`; };
const bankOf = (input: Record<string, unknown>) => { const b = int(input, 'bank_account', 'Bankkonto'); if (b < 1900 || b > 1999) throw new ValidationError('Välj ett bankkonto (19xx)'); return b; };
const amt = (input: Record<string, unknown>, k: string, label: string, required = true) => { const s = str(input, k); if (!s) { if (required) throw new ValidationError(`Ange ${label}`); return 0; } const a = parseAmount(s); if (a == null || a < 0 || (required && a === 0)) throw new ValidationError(`Ogiltigt belopp: ${label}`); return a; };
const past = (input: Record<string, unknown>, k: string, label: string) => { const d = date(input, k, label); if (d > today()) throw new ValidationError('Datum framåt i tiden'); return d; };
const prevMonth = (t: string) => { const [y, m] = t.split('-').map(Number); return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`; };
const TAXED = [ACCOUNTS.desk, ACCOUNTS.officeTaxed];

/** Momspliktig och total omsättning hittills i år (öre exkl. moms) */
async function turnover(db: Tx | typeof sql, companyId: number, year: string) {
  const [r] = await db<{ taxed: number; total: number }[]>`SELECT
    (SELECT coalesce(sum(net) FILTER (WHERE account = ANY(${TAXED})),0) FROM cw_invoices WHERE company_id = ${companyId} AND left(month,4) = ${year})::float8
    + (SELECT coalesce(sum(net),0) FROM cw_meetings WHERE company_id = ${companyId} AND to_char(day,'YYYY') = ${year})::float8 AS taxed,
    (SELECT coalesce(sum(net),0) FROM cw_invoices WHERE company_id = ${companyId} AND left(month,4) = ${year})::float8
    + (SELECT coalesce(sum(net),0) FROM cw_meetings WHERE company_id = ${companyId} AND to_char(day,'YYYY') = ${year})::float8 AS total`;
  return r;
}

export async function overview(companyId: number) {
  const t = today(), prev = prevMonth(t);
  const [members, invoices, costs, to] = await Promise.all([
    sql<{ id: number; name: string; orgnr: string | null; kind: Kind; voluntary: boolean; monthly: number; started_on: string; ended_on: string | null }[]>`SELECT id, name, orgnr, kind, voluntary, monthly::float8 AS monthly,
      to_char(started_on,'YYYY-MM-DD') AS started_on, to_char(ended_on,'YYYY-MM-DD') AS ended_on FROM cw_members WHERE company_id = ${companyId} ORDER BY name`,
    sql<{ member_id: number; month: string }[]>`SELECT member_id, month FROM cw_invoices WHERE company_id = ${companyId} AND month >= ${prev}`,
    sql<{ id: number; description: string; net: number; vat: number; deductible: number; day: string }[]>`SELECT id, description, net::float8 AS net, vat::float8 AS vat, deductible::float8 AS deductible, to_char(day,'YYYY-MM-DD') AS day
      FROM cw_costs WHERE company_id = ${companyId} ORDER BY day DESC, id DESC LIMIT 30`,
    turnover(sql, companyId, t.slice(0, 4)),
  ]);
  const done = new Set(invoices.map((i) => `${i.member_id}:${i.month}`));
  return { prev, share: taxedShare(to.taxed, to.total), costs,
    members: members.map((m) => ({ ...m, behind: m.started_on <= monthEndOf(prev) && (!m.ended_on || m.ended_on >= prev + '-01') && !done.has(`${m.id}:${prev}`) })) };
}

export async function addMember(actor: Actor, input: Record<string, unknown>) {
  const name = str(input, 'name', { required: true, label: 'Medlem', max: 200 });
  const kind = str(input, 'kind') as Kind; if (!(kind in KINDS)) throw new ValidationError('Välj plats eller kontorsrum');
  const orgnr = str(input, 'orgnr', { max: 20 }).replace(/\D/g, '') || null;
  if (orgnr && !/^\d{10}$/.test(orgnr)) throw new ValidationError('Organisationsnumret ska ha tio siffror');
  const voluntary = kind === 'office' && str(input, 'voluntary') === 'on';
  if (voluntary && (!orgnr || str(input, 'vat_registered') !== 'on'))
    throw new ValidationError('Frivillig skattskyldighet kräver att hyresgästen är momsregistrerad och använder lokalen i momspliktig verksamhet – ange organisationsnummer och bekräfta');
  const monthly = amt(input, 'monthly', 'månadsavgiften exklusive moms'); const started = date(input, 'started_on', 'Startdatum');
  const r = await sql<{ id: number }[]>`INSERT INTO cw_members (company_id, name, orgnr, kind, voluntary, monthly, started_on) VALUES (${actor.companyId}, ${name}, ${orgnr}, ${kind}, ${voluntary}, ${monthly}, ${started})
    ON CONFLICT (company_id, name) DO NOTHING RETURNING id`;
  if (!r.length) throw new ConflictError('Medlemmen finns redan');
  await auditBy(sql, actor, 'create', 'cw_member', r[0].id, { kind, voluntary });
  return { name, voluntary, exempt: kind === 'office' && !voluntary };
}

export async function endMember(actor: Actor, id: number, input: Record<string, unknown>) {
  const d = date(input, 'ended_on', 'Slutdatum');
  const r = await sql`UPDATE cw_members SET ended_on = ${d} WHERE id = ${id} AND company_id = ${actor.companyId} AND ended_on IS NULL AND started_on <= ${d}`;
  if (!r.count) throw new ConflictError('Medlemskapet kan inte avslutas det datumet');
  await auditBy(sql, actor, 'end', 'cw_member', id, { d });
}

/** Månadsfakturering av alla aktiva medlemmar som inte redan är fakturerade för månaden */
export async function invoiceMonth(actor: Actor, input: Record<string, unknown>) {
  const month = str(input, 'month'); if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new ValidationError('Ange månad (ÅÅÅÅ-MM)');
  const t = today(); if (month > t.slice(0, 7)) throw new ValidationError('Månaden har inte börjat');
  const d = month + '-01';
  return sql.begin(async (tx) => {
    await tx`SELECT pg_advisory_xact_lock(hashtext(${'cw_invoice:' + actor.companyId + ':' + month}))`;
    const members = await tx<{ id: number; name: string; kind: Kind; voluntary: boolean; monthly: number }[]>`SELECT id, name, kind, voluntary, monthly::float8 AS monthly FROM cw_members m
      WHERE company_id = ${actor.companyId} AND started_on <= ${monthEndOf(month)} AND (ended_on IS NULL OR ended_on >= ${d})
      AND NOT EXISTS (SELECT 1 FROM cw_invoices i WHERE i.member_id = m.id AND i.month = ${month}) ORDER BY name`;
    let net = 0, vat = 0, n = 0;
    for (const m of members) {
      const r = rentOf(m.kind, m.voluntary, m.monthly);
      const [ins] = await tx<{ id: number }[]>`INSERT INTO cw_invoices (company_id, member_id, month, account, net, vat) VALUES (${actor.companyId}, ${m.id}, ${month}, ${r.account}, ${r.net}, ${r.vat}) ON CONFLICT DO NOTHING RETURNING id`;
      if (!ins) continue;
      await ensure(tx, actor.companyId, r.lines);
      const v = await createVoucher(tx, { actor, date: d, description: `${m.kind === 'desk' ? 'Coworking' : 'Kontorshyra'} ${month}: ${m.name}${r.vat ? '' : ' (momsfri)'}`, lines: fromSigned(r.lines), sourceType: 'cw_rent', sourceId: ins.id });
      await tx`UPDATE cw_invoices SET voucher_id = ${v.id} WHERE id = ${ins.id}`;
      net += r.net; vat += r.vat; n++;
    }
    await auditBy(tx, actor, 'invoice', 'cw_month', null, { month, n, net });
    return { n, net, vat };
  });
}

export async function meeting(actor: Actor, input: Record<string, unknown>) {
  const customer = str(input, 'customer', { required: true, label: 'Kund', max: 200 }); const hours = parseHours(str(input, 'hours')); if (hours == null) throw new ValidationError('Ange antal timmar');
  const rate = amt(input, 'rate', 'timpriset exklusive moms'); const d = past(input, 'day', 'Datum');
  return sql.begin(async (tx) => {
    const r = meetingLines(hours, rate);
    const [ins] = await tx<{ id: number }[]>`INSERT INTO cw_meetings (company_id, customer, day, hours, net, vat) VALUES (${actor.companyId}, ${customer}, ${d}, ${hours}, ${r.net}, ${r.vat}) RETURNING id`;
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `Mötesrum ${String(hours).replace('.', ',')} h: ${customer}`, lines: fromSigned(r.lines), sourceType: 'cw_meeting', sourceId: ins.id });
    await tx`UPDATE cw_meetings SET voucher_id = ${v.id} WHERE id = ${ins.id}`;
    await auditBy(tx, actor, 'meeting', 'cw_meeting', ins.id, { net: r.net });
    return r;
  });
}

/** Gemensam kostnad: ingående moms dras av med den momspliktiga andelen av årets omsättning */
export async function sharedCost(actor: Actor, input: Record<string, unknown>) {
  const description = str(input, 'description', { required: true, label: 'Beskrivning', max: 200 });
  const net = amt(input, 'net', 'beloppet exklusive moms'), vat = amt(input, 'vat', 'momsen', false); if (vat > Math.round(net * 25 / 100)) throw new ValidationError('Momsen kan vara högst 25 % av beloppet');
  const d = past(input, 'day', 'Datum'); const bank = bankOf(input);
  return sql.begin(async (tx) => {
    const to = await turnover(tx, actor.companyId, d.slice(0, 4));
    if (vat && to.total <= 0) throw new ValidationError('Fakturera hyror eller mötesrum först – avdraget beräknas på årets omsättning');
    const r = costLines(net, vat, to.taxed, to.total, bank);
    const [ins] = await tx<{ id: number }[]>`INSERT INTO cw_costs (company_id, description, net, vat, deductible, day) VALUES (${actor.companyId}, ${description}, ${net}, ${vat}, ${r.deductible}, ${d}) RETURNING id`;
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `Gemensam kostnad: ${description} (avdrag ${String(taxedShare(to.taxed, to.total)).replace('.', ',')} %)`, lines: fromSigned(r.lines), sourceType: 'cw_cost', sourceId: ins.id });
    await tx`UPDATE cw_costs SET voucher_id = ${v.id} WHERE id = ${ins.id}`;
    await auditBy(tx, actor, 'cost', 'cw_cost', ins.id, { net, vat, deductible: r.deductible });
    return { deductible: r.deductible, share: taxedShare(to.taxed, to.total) };
  });
}

/** Att göra: aktiva medlemmar som inte är fakturerade för föregående månad */
export async function todoCount(companyId: number) {
  const prev = prevMonth(today());
  const [r] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM cw_members m WHERE company_id = ${companyId} AND started_on <= ${monthEndOf(prev)} AND (ended_on IS NULL OR ended_on >= ${prev + '-01'})
    AND NOT EXISTS (SELECT 1 FROM cw_invoices i WHERE i.member_id = m.id AND i.month = ${prev})`;
  return r.n;
}
