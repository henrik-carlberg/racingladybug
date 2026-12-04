import 'server-only';
import { sql, type Tx } from '@/lib/db';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors';
import { auditBy } from '@/lib/server/audit';
import { createVoucher } from '@/lib/server/ledger';
import { fromSigned } from '@/lib/ledger-lines';
import { parseAmount } from '@/lib/money';
import { today } from '@/lib/format';
import { bool, date, int, str } from './input';
import type { Actor } from './actor';
import { ACCOUNTS, RUT_CAP, activeIn, extraLines, monthAmount, monthLines, overHours, paidHours, performedPct } from '@/lib/home-care';
import { prevMonth } from '@/lib/schools';

const monthOk = (m: string) => /^\d{4}-(0[1-9]|1[0-2])$/.test(m);
const NAMES: Record<number, string> = { [ACCOUNTS.receivable]: 'Kundfordringar', [ACCOUNTS.exempt]: 'Momsfri försäljning (hemtjänst enligt LOV)', [ACCOUNTS.sales]: 'Försäljning tilläggstjänster, 25 % moms', [ACCOUNTS.outVat]: 'Utgående moms 25 %', [ACCOUNTS.rut]: 'Fordran Skatteverket, RUT' };
const ensure = async (tx: Tx, companyId: number, lines: { account: number }[]) => { for (const l of lines) if (NAMES[l.account]) await tx`INSERT INTO accounts (company_id, number, name) VALUES (${companyId}, ${l.account}, ${NAMES[l.account]}) ON CONFLICT DO NOTHING`; };
const hoursOf = (input: Record<string, unknown>, k: string, label: string) => {
  const h = Number(str(input, k).replace(',', '.'));
  if (!str(input, k) || !Number.isFinite(h) || h < 0 || h > 744 || Math.abs(h * 100 - Math.round(h * 100)) > 1e-6) throw new ValidationError(`Ange ${label} (högst två decimaler)`);
  return Math.round(h * 100) / 100;
};
// Brukaren anges med en kod – inte personnummer eller namn (dataminimering)
const PNR = /\d{6}[-+]?\d{4}/;

type Client = { id: number; code: string; municipality: string; granted_hours: number; hourly_rate: number; start_on: string; end_on: string | null };

export async function overview(companyId: number, month: string) {
  if (!monthOk(month)) throw new ValidationError('Ogiltig månad');
  const year = month.slice(0, 4);
  const [clients, months, extras] = await Promise.all([
    sql<Client[]>`SELECT id, code, municipality, granted_hours::float8 AS granted_hours, hourly_rate::float8 AS hourly_rate, to_char(start_on,'YYYY-MM-DD') AS start_on, to_char(end_on,'YYYY-MM-DD') AS end_on FROM home_care_clients WHERE company_id = ${companyId} ORDER BY code`,
    sql<{ client_id: number; period: string; performed_hours: number; paid_hours: number; amount: number; voucher_id: number | null }[]>`
      SELECT client_id, period, performed_hours::float8 AS performed_hours, paid_hours::float8 AS paid_hours, amount::float8 AS amount, voucher_id FROM home_care_months WHERE company_id = ${companyId} AND period LIKE ${year + '-%'}`,
    sql<{ id: number; client_id: number; done_on: string; description: string; amount: number; vat: number; rut: number; voucher_id: number | null }[]>`
      SELECT id, client_id, to_char(done_on,'YYYY-MM-DD') AS done_on, description, amount::float8 AS amount, vat::float8 AS vat, rut::float8 AS rut, voucher_id FROM home_care_extras WHERE company_id = ${companyId} AND extract(year FROM done_on) = ${Number(year)} ORDER BY done_on DESC, id DESC`,
  ]);
  const prev = prevMonth(today().slice(0, 7));
  return {
    clients: clients.map((c) => {
      const m = months.find((x) => x.client_id === c.id && x.period === month) ?? null;
      return { ...c, active: activeIn({ startOn: c.start_on, endOn: c.end_on }, month), month: m, pct: m ? performedPct(m.performed_hours, c.granted_hours) : null, over: m ? overHours(m.performed_hours, c.granted_hours) : 0,
        rutUsed: extras.filter((e) => e.client_id === c.id).reduce((s, e) => s + e.rut, 0),
        missingPrev: activeIn({ startOn: c.start_on, endOn: c.end_on }, prev) && prev < today().slice(0, 7) && !months.some((x) => x.client_id === c.id && x.period === prev) && prev.slice(0, 4) === year };
    }),
    extras: extras.map((e) => ({ ...e, client: clients.find((c) => c.id === e.client_id)?.code ?? '' })),
    total: months.filter((m) => m.period === month).reduce((s, m) => s + m.amount, 0),
  };
}

export async function addClient(actor: Actor, input: Record<string, unknown>) {
  const code = str(input, 'code', { required: true, label: 'Brukarkod', max: 40 });
  if (PNR.test(code)) throw new ValidationError('Ange en kod – inte personnummer');
  const municipality = str(input, 'municipality', { required: true, label: 'Kommun', max: 100 });
  const granted = hoursOf(input, 'granted_hours', 'beviljade timmar per månad');
  const rate = parseAmount(str(input, 'hourly_rate'));
  if (rate == null || rate <= 0) throw new ValidationError('Ange kommunens ersättning per timme');
  const start = date(input, 'start_on', 'Från'), end = date(input, 'end_on', 'Till', false) || null;
  if (end && end < start) throw new ValidationError('Slutdatum före startdatum');
  const r = await sql<{ id: number }[]>`INSERT INTO home_care_clients (company_id, code, municipality, granted_hours, hourly_rate, start_on, end_on) VALUES (${actor.companyId}, ${code}, ${municipality}, ${granted}, ${rate}, ${start}, ${end})
    ON CONFLICT (company_id, code) DO NOTHING RETURNING id`;
  if (!r.length) throw new ConflictError('Brukarkoden finns redan');
  await auditBy(sql, actor, 'create', 'home_care_client', r[0].id, { granted, rate });
}

/** Utförd tid för månaden – kommunen faktureras för utförd tid upp till den beviljade */
export async function reportMonth(actor: Actor, clientId: number, input: Record<string, unknown>) {
  const period = str(input, 'period');
  if (!monthOk(period)) throw new ValidationError('Ogiltig månad');
  const performed = hoursOf(input, 'performed_hours', 'utförda timmar');
  const d = date(input, 'date', 'Fakturadatum');
  return sql.begin(async (tx) => {
    const [c] = await tx<Client[]>`SELECT id, code, municipality, granted_hours::float8 AS granted_hours, hourly_rate::float8 AS hourly_rate, to_char(start_on,'YYYY-MM-DD') AS start_on, to_char(end_on,'YYYY-MM-DD') AS end_on FROM home_care_clients WHERE id = ${clientId} AND company_id = ${actor.companyId} FOR UPDATE`;
    if (!c) throw new NotFoundError('Brukaren');
    if (!activeIn({ startOn: c.start_on, endOn: c.end_on }, period)) throw new ValidationError('Beslutet gäller inte den månaden');
    const amount = monthAmount({ performed, granted: c.granted_hours, rate: c.hourly_rate });
    const paid = paidHours(performed, c.granted_hours);
    const r = await tx<{ id: number }[]>`INSERT INTO home_care_months (company_id, client_id, period, performed_hours, paid_hours, amount) VALUES (${actor.companyId}, ${clientId}, ${period}, ${performed}, ${paid}, ${amount})
      ON CONFLICT (client_id, period) DO NOTHING RETURNING id`;
    if (!r.length) throw new ConflictError('Månaden är redan rapporterad');
    if (amount) {
      const l = monthLines(amount);
      await ensure(tx, actor.companyId, l);
      const v = await createVoucher(tx, { actor, date: d, description: `Hemtjänst ${period} ${c.municipality}: brukare ${c.code}, ${paid} h`, lines: fromSigned(l), sourceType: 'home_care_month', sourceId: r[0].id });
      await tx`UPDATE home_care_months SET voucher_id = ${v.id} WHERE id = ${r[0].id}`;
    }
    await auditBy(tx, actor, 'report', 'home_care_client', clientId, { period, performed, amount });
    return { amount, over: overHours(performed, c.granted_hours) };
  });
}

export async function addExtra(actor: Actor, clientId: number, input: Record<string, unknown>) {
  const done = date(input, 'done_on', 'Datum');
  const description = str(input, 'description', { required: true, label: 'Tjänst', max: 200 });
  const amount = parseAmount(str(input, 'amount'));
  if (amount == null || amount <= 0) throw new ValidationError('Ange priset');
  const bank = int(input, 'bank_account', 'Bankkonto');
  if (bank < 1900 || bank > 1999) throw new ValidationError('Välj ett bankkonto (19xx)');
  return sql.begin(async (tx) => {
    const [c] = await tx<{ code: string; start_on: string; end_on: string | null }[]>`SELECT code, to_char(start_on,'YYYY-MM-DD') AS start_on, to_char(end_on,'YYYY-MM-DD') AS end_on FROM home_care_clients WHERE id = ${clientId} AND company_id = ${actor.companyId} FOR UPDATE`;
    if (!c) throw new NotFoundError('Brukaren');
    if (done < c.start_on || (c.end_on && done > c.end_on)) throw new ValidationError('Datumet ligger utanför brukarens beslutsperiod');
    const [u] = await tx<{ rut: number }[]>`SELECT COALESCE(sum(rut), 0)::float8 AS rut FROM home_care_extras WHERE client_id = ${clientId} AND extract(year FROM done_on) = ${Number(done.slice(0, 4))}`;
    const r = extraLines({ amount, rut: bool(input, 'rut'), rutUsed: u.rut, bank });
    const [row] = await tx<{ id: number }[]>`INSERT INTO home_care_extras (company_id, client_id, done_on, description, amount, vat, rut) VALUES (${actor.companyId}, ${clientId}, ${done}, ${description}, ${amount}, ${r.vat}, ${r.rut}) RETURNING id`;
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: done, description: `Tilläggstjänst brukare ${c.code}: ${description}${r.rut ? ' (RUT)' : ''}`, lines: fromSigned(r.lines), sourceType: 'home_care_extra', sourceId: row.id });
    await tx`UPDATE home_care_extras SET voucher_id = ${v.id} WHERE id = ${row.id}`;
    await auditBy(tx, actor, 'create', 'home_care_extra', row.id, { amount, rut: r.rut });
    return { vat: r.vat, rut: r.rut, capped: bool(input, 'rut') && r.rut < Math.round(amount / 2), left: RUT_CAP - u.rut - r.rut };
  });
}

/** Att göra: aktiva brukare utan rapporterad tid för förra månaden */
export async function todoCount(companyId: number) {
  const prev = prevMonth(today().slice(0, 7));
  const [r] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM home_care_clients c WHERE c.company_id = ${companyId}
    AND to_char(c.start_on,'YYYY-MM') <= ${prev} AND (c.end_on IS NULL OR to_char(c.end_on,'YYYY-MM') >= ${prev})
    AND NOT EXISTS (SELECT 1 FROM home_care_months m WHERE m.client_id = c.id AND m.period = ${prev})`;
  return r.n;
}
