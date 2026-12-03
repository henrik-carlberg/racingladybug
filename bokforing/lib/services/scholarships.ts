import 'server-only';
import { sql } from '@/lib/db';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors';
import { auditBy } from '@/lib/server/audit';
import { createVoucher } from '@/lib/server/ledger';
import { fromSigned } from '@/lib/ledger-lines';
import { parseAmount } from '@/lib/money';
import { EXPENSE_ACCOUNT, VERDICT_LABELS, classify, needsReporting, type Verdict } from '@/lib/scholarships';
import { bool, date, int, str } from './input';
import type { Actor } from './actor';

export async function overview(companyId: number) {
  const [funds, awards] = await Promise.all([
    sql<{ id: number; name: string; purpose: string; capital: number }[]>`SELECT id, name, purpose, capital::float8 AS capital FROM scholarship_funds WHERE company_id = ${companyId} ORDER BY name`,
    sql<{ id: number; fund_id: number; recipient: string; amount: number; decided_on: string; minutes_ref: string; verdict: Verdict; voucher_id: number | null; reported_on: string | null }[]>`
      SELECT id, fund_id, recipient, amount::float8 AS amount, to_char(decided_on,'YYYY-MM-DD') AS decided_on, minutes_ref, verdict, voucher_id, to_char(reported_on,'YYYY-MM-DD') AS reported_on
      FROM scholarships WHERE company_id = ${companyId} ORDER BY decided_on DESC, id DESC`,
  ]);
  return {
    funds: funds.map((f) => { const used = awards.filter((a) => a.fund_id === f.id).reduce((s, a) => s + a.amount, 0); return { ...f, used, left: f.capital - used }; }),
    awards: awards.map((a) => ({ ...a, fund: funds.find((f) => f.id === a.fund_id)?.name ?? '', label: VERDICT_LABELS[a.verdict], toReport: needsReporting(a.verdict) && !a.reported_on })),
  };
}

export async function addFund(actor: Actor, input: Record<string, unknown>) {
  const name = str(input, 'name', { required: true, label: 'Fond', max: 200 });
  const purpose = str(input, 'purpose', { required: true, label: 'Ändamål', max: 1000 });
  const capital = parseAmount(str(input, 'capital'));
  if (capital == null || capital < 0) throw new ValidationError('Ange fondens disponibla medel');
  const [r] = await sql<{ id: number }[]>`INSERT INTO scholarship_funds (company_id, name, purpose, capital) VALUES (${actor.companyId}, ${name}, ${purpose}, ${capital}) RETURNING id`;
  await auditBy(sql, actor, 'create', 'scholarship_fund', r.id, { name, capital });
}

export async function award(actor: Actor, input: Record<string, unknown>) {
  const fundId = int(input, 'fund_id', 'Fond');
  const recipient = str(input, 'recipient', { required: true, label: 'Mottagare', max: 200 });
  const amount = parseAmount(str(input, 'amount'));
  if (amount == null || amount <= 0) throw new ValidationError('Ange stipendiets belopp');
  const decided = date(input, 'decided_on', 'Beslutat');
  const minutes = str(input, 'minutes_ref', { required: true, label: 'Protokoll (beslut)', max: 100 });
  if (!bool(input, 'within_purpose')) throw new ValidationError('Stipendiet måste rymmas inom fondens ändamål');
  const flags = { forEducation: bool(input, 'for_education'), periodic: bool(input, 'periodic'), counterPerformance: bool(input, 'counter_performance'), fromEmployer: bool(input, 'from_employer') };
  const verdict = classify(flags);
  const book = bool(input, 'book');
  const bank = book ? int(input, 'bank_account', 'Bankkonto') : 0;
  if (book && (bank < 1900 || bank > 1999)) throw new ValidationError('Välj ett bankkonto (19xx)');
  return sql.begin(async (tx) => {
    const [f] = await tx<{ name: string; capital: number }[]>`SELECT name, capital::float8 AS capital FROM scholarship_funds WHERE id = ${fundId} AND company_id = ${actor.companyId} FOR UPDATE`;
    if (!f) throw new NotFoundError('Fonden');
    const [{ used }] = await tx<{ used: number }[]>`SELECT COALESCE(sum(amount), 0)::float8 AS used FROM scholarships WHERE fund_id = ${fundId}`;
    if (used + amount > f.capital) throw new ValidationError(`Fonden räcker inte – kvar ${((f.capital - used) / 100).toFixed(2).replace('.', ',')} kr`);
    const [row] = await tx<{ id: number }[]>`INSERT INTO scholarships (company_id, fund_id, recipient, pnr, amount, decided_on, minutes_ref, for_education, periodic, counter_performance, from_employer, verdict)
      VALUES (${actor.companyId}, ${fundId}, ${recipient}, ${str(input, 'pnr', { max: 13 }).replace(/\D/g, '')}, ${amount}, ${decided}, ${minutes}, ${flags.forEducation}, ${flags.periodic}, ${flags.counterPerformance}, ${flags.fromEmployer}, ${verdict}) RETURNING id`;
    if (book) {
      await tx`INSERT INTO accounts (company_id, number, name) VALUES (${actor.companyId}, ${EXPENSE_ACCOUNT}, 'Övriga externa kostnader (utdelade stipendier)') ON CONFLICT DO NOTHING`;
      const v = await createVoucher(tx, { actor, date: decided, description: `Stipendium ur ${f.name}: ${recipient}`, lines: fromSigned([{ account: EXPENSE_ACCOUNT, amount }, { account: bank, amount: -amount }]), sourceType: 'scholarship', sourceId: row.id });
      await tx`UPDATE scholarships SET voucher_id = ${v.id} WHERE id = ${row.id}`;
    }
    await auditBy(tx, actor, 'create', 'scholarship', row.id, { amount, verdict });
    return { verdict, left: f.capital - used - amount };
  });
}

export async function markReported(actor: Actor, id: number, input: Record<string, unknown>) {
  const d = date(input, 'reported_on', 'Redovisat');
  const r = await sql`UPDATE scholarships SET reported_on = ${d} WHERE id = ${id} AND company_id = ${actor.companyId} AND reported_on IS NULL AND verdict <> 'tax_free' RETURNING id`;
  if (!r.length) throw new ConflictError('Stipendiet finns inte, är skattefritt eller redan redovisat');
  await auditBy(sql, actor, 'reported', 'scholarship', id, { date: d });
}

export async function todoCount(companyId: number) {
  const [{ n }] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM scholarships WHERE company_id = ${companyId} AND verdict <> 'tax_free' AND reported_on IS NULL`;
  return n;
}
