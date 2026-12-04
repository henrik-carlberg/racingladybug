import 'server-only';
import { sql } from '@/lib/db';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors';
import { auditBy } from '@/lib/server/audit';
import { createVoucher } from '@/lib/server/ledger';
import { fromSigned } from '@/lib/ledger-lines';
import { parseAmount } from '@/lib/money';
import { today } from '@/lib/format';
import { date, int, str } from './input';
import type { Actor } from './actor';
import { ACCOUNTS, FORM_LABELS, compensation, deviation, expected, lines, prevMonth, type Form } from '@/lib/schools';

const monthOk = (m: string) => /^\d{4}-(0[1-9]|1[0-2])$/.test(m);
const NAMES: Record<number, string> = { [ACCOUNTS.revenue]: 'Momsfri försäljning (skolpeng och barnomsorgsbidrag)', [ACCOUNTS.compensation]: 'Momskompensation från kommunen 6 %' };

export async function overview(companyId: number, month: string) {
  if (!monthOk(month)) throw new ValidationError('Ogiltig månad');
  const [units, months] = await Promise.all([
    sql<{ id: number; name: string; form: Form; municipality: string; rate: number; created: string }[]>`SELECT id, name, form, municipality, rate::float8 AS rate, to_char(created_at,'YYYY-MM') AS created FROM school_units WHERE company_id = ${companyId} ORDER BY name`,
    sql<{ id: number; unit_id: number; period: string; pupils: number; amount: number; compensation: number; voucher_id: number | null }[]>`
      SELECT id, unit_id, period, pupils, amount::float8 AS amount, compensation::float8 AS compensation, voucher_id FROM school_months WHERE company_id = ${companyId} ORDER BY period DESC LIMIT 600`,
  ]);
  const prev = prevMonth(today().slice(0, 7));
  return {
    units: units.map((u) => {
      const m = months.find((x) => x.unit_id === u.id && x.period === month) ?? null;
      return { ...u, label: FORM_LABELS[u.form], month: m, deviation: m ? deviation({ pupils: m.pupils, rate: u.rate, amount: m.amount }) : null,
        missingPrev: u.created <= prev && !months.some((x) => x.unit_id === u.id && x.period === prev) };
    }),
    history: months.slice(0, 60).map((m) => ({ ...m, unit: units.find((u) => u.id === m.unit_id)?.name ?? '' })),
    year: months.filter((m) => m.period.startsWith(month.slice(0, 4))).reduce((s, m) => ({ amount: s.amount + m.amount, compensation: s.compensation + m.compensation }), { amount: 0, compensation: 0 }),
  };
}

export async function addUnit(actor: Actor, input: Record<string, unknown>) {
  const name = str(input, 'name', { required: true, label: 'Namn', max: 200 });
  const form = str(input, 'form') as Form;
  if (!['preschool', 'school', 'leisure'].includes(form)) throw new ValidationError('Välj skolform');
  const municipality = str(input, 'municipality', { required: true, label: 'Kommun', max: 100 });
  const rate = parseAmount(str(input, 'rate'));
  if (rate == null || rate <= 0) throw new ValidationError('Ange bidrag per barn eller elev och månad');
  const r = await sql<{ id: number }[]>`INSERT INTO school_units (company_id, name, form, municipality, rate) VALUES (${actor.companyId}, ${name}, ${form}, ${municipality}, ${rate}) ON CONFLICT (company_id, name) DO NOTHING RETURNING id`;
  if (!r.length) throw new ConflictError('Enheten finns redan');
  await auditBy(sql, actor, 'create', 'school_unit', r[0].id, { form, rate });
}

export async function report(actor: Actor, unitId: number, input: Record<string, unknown>) {
  const period = str(input, 'period');
  if (!monthOk(period)) throw new ValidationError('Ogiltig månad');
  const pupils = int(input, 'pupils', 'Antal barn eller elever');
  if (pupils < 0 || pupils > 100000) throw new ValidationError('Ogiltigt antal');
  const received = date(input, 'received_on', 'Datum');
  const bank = int(input, 'bank_account', 'Bankkonto');
  if (bank < 1900 || bank > 1999) throw new ValidationError('Välj ett bankkonto (19xx)');
  return sql.begin(async (tx) => {
    const [u] = await tx<{ name: string; rate: number; municipality: string }[]>`SELECT name, rate::float8 AS rate, municipality FROM school_units WHERE id = ${unitId} AND company_id = ${actor.companyId} FOR UPDATE`;
    if (!u) throw new NotFoundError('Enheten');
    const amount = str(input, 'amount') ? parseAmount(str(input, 'amount')) : expected(pupils, u.rate);
    if (amount == null || amount < 0) throw new ValidationError('Ogiltigt belopp');
    if (!amount) throw new ValidationError('Inget bidrag att bokföra');
    const comp = compensation(amount);
    const r = await tx<{ id: number }[]>`INSERT INTO school_months (company_id, unit_id, period, pupils, amount, compensation, received_on) VALUES (${actor.companyId}, ${unitId}, ${period}, ${pupils}, ${amount}, ${comp}, ${received})
      ON CONFLICT (unit_id, period) DO NOTHING RETURNING id`;
    if (!r.length) throw new ConflictError('Månaden är redan bokförd');
    const l = lines({ amount, compensation: comp, bank });
    for (const x of l) if (NAMES[x.account]) await tx`INSERT INTO accounts (company_id, number, name) VALUES (${actor.companyId}, ${x.account}, ${NAMES[x.account]}) ON CONFLICT DO NOTHING`;
    const v = await createVoucher(tx, { actor, date: received, description: `Bidrag ${period} från ${u.municipality}: ${u.name}, ${pupils} st`, lines: fromSigned(l), sourceType: 'school_month', sourceId: r[0].id });
    await tx`UPDATE school_months SET voucher_id = ${v.id} WHERE id = ${r[0].id}`;
    await auditBy(tx, actor, 'report', 'school_unit', unitId, { period, pupils, amount });
    return { amount, compensation: comp, deviation: deviation({ pupils, rate: u.rate, amount }) };
  });
}

/** Att göra: enheter som saknar bokfört bidrag för förra månaden */
export async function todoCount(companyId: number) {
  const prev = prevMonth(today().slice(0, 7));
  const [r] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM school_units u WHERE u.company_id = ${companyId} AND to_char(u.created_at,'YYYY-MM') <= ${prev}
    AND NOT EXISTS (SELECT 1 FROM school_months m WHERE m.unit_id = u.id AND m.period = ${prev})`;
  return r.n;
}
