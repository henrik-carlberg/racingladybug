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
import { ACCOUNTS, EXPIRY_DAYS, authorizedOn, guardingNet, invoiceLines, parseHours } from '@/lib/security-guard';

const NAMES: Record<number, string> = { [ACCOUNTS.guarding]: 'Bevakningstjänster, 25 % moms', [ACCOUNTS.callout]: 'Larmutryckningar, 25 % moms', [ACCOUNTS.monitoring]: 'Larmövervakning, 25 % moms',
  [ACCOUNTS.vat25]: 'Utgående moms 25 %', [ACCOUNTS.receivable]: 'Kundfordringar' };
const ensure = async (tx: Tx, companyId: number, lines: { account: number }[]) => { for (const l of lines) if (NAMES[l.account]) await tx`INSERT INTO accounts (company_id, number, name) VALUES (${companyId}, ${l.account}, ${NAMES[l.account]}) ON CONFLICT DO NOTHING`; };
const bankOf = (input: Record<string, unknown>) => { const b = int(input, 'bank_account', 'Bankkonto'); if (b < 1900 || b > 1999) throw new ValidationError('Välj ett bankkonto (19xx)'); return b; };
const amt = (input: Record<string, unknown>, k: string, label: string, required = true) => { const s = str(input, k); if (!s) { if (required) throw new ValidationError(`Ange ${label}`); return 0; } const a = parseAmount(s); if (a == null || a < 0 || (required && a === 0)) throw new ValidationError(`Ogiltigt belopp: ${label}`); return a; };
const past = (input: Record<string, unknown>, k: string, label: string) => { const d = date(input, k, label); if (d > today()) throw new ValidationError('Datum framåt i tiden'); return d; };

export async function overview(companyId: number) {
  const t = today();
  const [guards, assignments, subs] = await Promise.all([
    sql<{ id: number; name: string; expires_on: string }[]>`SELECT id, name, to_char(expires_on,'YYYY-MM-DD') AS expires_on FROM sg_guards WHERE company_id = ${companyId} ORDER BY name`,
    sql<{ id: number; guard: string; customer: string; kind: 'guarding' | 'callout'; day: string; hours: number; ob_hours: number; net: number }[]>`SELECT a.id, g.name AS guard, a.customer, a.kind, to_char(a.day,'YYYY-MM-DD') AS day,
      a.hours::float8 AS hours, a.ob_hours::float8 AS ob_hours, a.net::float8 AS net FROM sg_assignments a JOIN sg_guards g ON g.id = a.guard_id WHERE a.company_id = ${companyId} ORDER BY a.day DESC, a.id DESC LIMIT 50`,
    sql<{ id: number; customer: string; site: string; monthly: number; active: boolean; last: string | null }[]>`SELECT s.id, s.customer, s.site, s.monthly::float8 AS monthly, s.active,
      (SELECT max(month) FROM sg_sub_invoices i WHERE i.subscription_id = s.id) AS last FROM sg_subscriptions s WHERE s.company_id = ${companyId} ORDER BY s.customer, s.id`,
  ]);
  return { assignments, subs, guards: guards.map((g) => ({ ...g, expired: g.expires_on < t, expiring: g.expires_on >= t && g.expires_on <= addDays(t, EXPIRY_DAYS) })) };
}

export async function saveGuard(actor: Actor, input: Record<string, unknown>) {
  const name = str(input, 'name', { required: true, label: 'Namn', max: 200 }); const exp = date(input, 'expires_on', 'Godkännandet gäller till');
  const [r] = await sql<{ id: number }[]>`INSERT INTO sg_guards (company_id, name, expires_on) VALUES (${actor.companyId}, ${name}, ${exp})
    ON CONFLICT (company_id, name) DO UPDATE SET expires_on = EXCLUDED.expires_on RETURNING id`;
  await auditBy(sql, actor, 'save', 'sg_guard', r.id, { expires_on: exp });
  return r.id;
}

/** Bevakningsuppdrag eller larmutryckning faktureras direkt – väktaren måste vara godkänd den dagen */
export async function invoiceAssignment(actor: Actor, input: Record<string, unknown>) {
  const guardId = int(input, 'guard_id', 'Väktare'); const customer = str(input, 'customer', { required: true, label: 'Kund', max: 200 });
  const kind = str(input, 'kind') === 'callout' ? 'callout' : 'guarding'; const d = past(input, 'day', 'Datum');
  let hours = 0, ob = 0, net: number;
  if (kind === 'guarding') {
    const h = parseHours(str(input, 'hours')), o = parseHours(str(input, 'ob_hours') || '0');
    if (h == null || h === 0) throw new ValidationError('Ange antal timmar (högst 24)'); if (o == null || o > h) throw new ValidationError('OB-timmarna kan inte vara fler än timmarna');
    const rate = amt(input, 'rate', 'timpriset'); const pct = int(input, 'ob_pct', 'OB-tillägg'); if (pct < 0 || pct > 200) throw new ValidationError('OB-tillägget ska vara 0–200 %');
    hours = h; ob = o; net = guardingNet(h, o, rate, pct);
  } else net = amt(input, 'fee', 'utryckningsavgiften');
  return sql.begin(async (tx) => {
    const [g] = await tx<{ name: string; expires_on: string }[]>`SELECT name, to_char(expires_on,'YYYY-MM-DD') AS expires_on FROM sg_guards WHERE id = ${guardId} AND company_id = ${actor.companyId}`;
    if (!g) throw new NotFoundError('Väktaren');
    if (!authorizedOn(g.expires_on, d)) throw new ConflictError(`${g.name}s godkännande gick ut ${g.expires_on}`);
    const r = invoiceLines(kind === 'callout' ? ACCOUNTS.callout : ACCOUNTS.guarding, net);
    const [ins] = await tx<{ id: number }[]>`INSERT INTO sg_assignments (company_id, guard_id, customer, kind, day, hours, ob_hours, net) VALUES (${actor.companyId}, ${guardId}, ${customer}, ${kind}, ${d}, ${hours}, ${ob}, ${net}) RETURNING id`;
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `${kind === 'callout' ? 'Larmutryckning' : 'Bevakning'}: ${customer} (${g.name})`, lines: fromSigned(r.lines), sourceType: 'security_assignment', sourceId: ins.id });
    await tx`UPDATE sg_assignments SET voucher_id = ${v.id} WHERE id = ${ins.id}`;
    await auditBy(tx, actor, 'invoice', 'sg_assignment', ins.id, { net, kind });
    return r;
  });
}

export async function addSubscription(actor: Actor, input: Record<string, unknown>) {
  const customer = str(input, 'customer', { required: true, label: 'Kund', max: 200 }); const site = str(input, 'site', { required: true, label: 'Objekt', max: 200 });
  const monthly = amt(input, 'monthly', 'månadsavgiften exklusive moms'); const starts = date(input, 'starts_on', 'Startdatum', false) || today();
  const [r] = await sql<{ id: number }[]>`INSERT INTO sg_subscriptions (company_id, customer, site, monthly, starts_on) VALUES (${actor.companyId}, ${customer}, ${site}, ${monthly}, ${starts}) RETURNING id`;
  await auditBy(sql, actor, 'create', 'sg_subscription', r.id, { monthly });
  return r.id;
}

/** Fakturera larmövervakning för en månad på alla aktiva abonnemang (en gång per abonnemang och månad) */
export async function invoiceMonth(actor: Actor, input: Record<string, unknown>) {
  const month = str(input, 'month'); if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new ValidationError('Ange månaden (ÅÅÅÅ-MM)');
  if (month > today().slice(0, 7)) throw new ValidationError('Månaden har inte börjat');
  const d = monthEndOf(month) > today() ? today() : monthEndOf(month);
  return sql.begin(async (tx) => {
    const subs = await tx<{ id: number; customer: string; site: string; monthly: number }[]>`SELECT id, customer, site, monthly::float8 AS monthly FROM sg_subscriptions WHERE company_id = ${actor.companyId} AND active AND to_char(starts_on,'YYYY-MM') <= ${month} ORDER BY id FOR UPDATE`;
    let n = 0, total = 0;
    for (const s of subs) {
      const [ins] = await tx<{ id: number }[]>`INSERT INTO sg_sub_invoices (company_id, subscription_id, month, net) VALUES (${actor.companyId}, ${s.id}, ${month}, ${s.monthly}) ON CONFLICT DO NOTHING RETURNING id`;
      if (!ins) continue;
      const r = invoiceLines(ACCOUNTS.monitoring, s.monthly);
      await ensure(tx, actor.companyId, r.lines);
      const v = await createVoucher(tx, { actor, date: d, description: `Larmövervakning ${month}: ${s.customer}, ${s.site}`, lines: fromSigned(r.lines), sourceType: 'security_monitoring', sourceId: ins.id });
      await tx`UPDATE sg_sub_invoices SET voucher_id = ${v.id} WHERE id = ${ins.id}`;
      n++; total += r.gross;
    }
    if (!n) throw new ConflictError(subs.length ? 'Alla aktiva abonnemang är redan fakturerade för månaden' : 'Inga aktiva abonnemang har startat den månaden');
    await auditBy(tx, actor, 'invoice_month', 'sg_subscription', null, { month, n, total });
    return { n, total };
  });
}

export async function toggleSubscription(actor: Actor, id: number) {
  const [r] = await sql<{ active: boolean }[]>`UPDATE sg_subscriptions SET active = NOT active WHERE id = ${id} AND company_id = ${actor.companyId} RETURNING active`;
  if (!r) throw new NotFoundError('Abonnemanget');
  await auditBy(sql, actor, r.active ? 'activate' : 'deactivate', 'sg_subscription', id, {});
  return r.active;
}

/** Att göra: väktare vars godkännande har gått ut eller går ut inom 30 dagar */
export async function todoCount(companyId: number) {
  const [r] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM sg_guards WHERE company_id = ${companyId} AND expires_on <= ${addDays(today(), EXPIRY_DAYS)}`;
  return r.n;
}
