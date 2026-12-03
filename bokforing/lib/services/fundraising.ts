import 'server-only';
import { sql } from '@/lib/db';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors';
import { auditBy } from '@/lib/server/audit';
import { createVoucher } from '@/lib/server/ledger';
import { fromSigned } from '@/lib/ledger-lines';
import { parseAmount } from '@/lib/money';
import { today } from '@/lib/format';
import { LOTTERY_ACCOUNT, LOTTERY_ISSUE_LABELS, REVOKE_YEARS, lotteryIssues, overStreak, shares, stakeLimit, validPeriod } from '@/lib/fundraising';
import { bool, date, int, str } from './input';
import type { Actor } from './actor';

const amount = (input: Record<string, unknown>, k: string, label: string) => {
  const v = parseAmount(str(input, k) || '0');
  if (v == null || v < 0) throw new ValidationError(`Ogiltigt belopp: ${label}`);
  return v;
};

export async function overview(companyId: number) {
  const [years, regs, lots] = await Promise.all([
    sql<{ year: number; total_income: number; purpose_paid: number; fundraising_costs: number; admin_costs: number; account_90: string; report_due: string | null; reported_on: string | null }[]>`
      SELECT year, total_income::float8 AS total_income, purpose_paid::float8 AS purpose_paid, fundraising_costs::float8 AS fundraising_costs, admin_costs::float8 AS admin_costs, account_90,
        to_char(report_due,'YYYY-MM-DD') AS report_due, to_char(reported_on,'YYYY-MM-DD') AS reported_on FROM fundraising_years WHERE company_id = ${companyId} ORDER BY year DESC`,
    sql<{ id: number; municipality: string; reference: string; valid_from: string; valid_to: string; controller: string }[]>`
      SELECT id, municipality, reference, to_char(valid_from,'YYYY-MM-DD') AS valid_from, to_char(valid_to,'YYYY-MM-DD') AS valid_to, controller FROM lottery_registrations WHERE company_id = ${companyId} ORDER BY valid_from DESC`,
    sql<{ id: number; registration_id: number; name: string; drawn_on: string; stakes: number; prize_value: number; max_cash_prize: number; voucher_id: number | null; reported_on: string | null }[]>`
      SELECT id, registration_id, name, to_char(drawn_on,'YYYY-MM-DD') AS drawn_on, stakes::float8 AS stakes, prize_value::float8 AS prize_value, max_cash_prize::float8 AS max_cash_prize, voucher_id,
        to_char(reported_on,'YYYY-MM-DD') AS reported_on FROM lotteries WHERE company_id = ${companyId} ORDER BY drawn_on DESC, id DESC`,
  ]);
  const yrs = years.map((y) => ({ ...y, ...shares({ year: y.year, totalIncome: y.total_income, purposePaid: y.purpose_paid, fundraisingCosts: y.fundraising_costs, adminCosts: y.admin_costs }) }));
  const streak = overStreak(years.map((y) => ({ year: y.year, totalIncome: y.total_income, purposePaid: y.purpose_paid, fundraisingCosts: y.fundraising_costs, adminCosts: y.admin_costs })));
  const t = today();
  const registrations = regs.map((r) => {
    const mine = lots.filter((l) => l.registration_id === r.id);
    const used = mine.reduce((s, l) => s + l.stakes, 0), limit = stakeLimit(Number(r.valid_from.slice(0, 4)));
    return { ...r, used, limit, pct: limit ? Math.round((used / limit) * 1000) / 10 : 0, active: r.valid_from <= t && r.valid_to >= t };
  });
  return { years: yrs, streak, revokeRisk: streak >= REVOKE_YEARS, registrations, lotteries: lots.map((l) => ({ ...l, pending: !l.reported_on && l.drawn_on <= t })) };
}

export async function saveYear(actor: Actor, input: Record<string, unknown>) {
  const year = int(input, 'year', 'År');
  if (year < 2000 || year > 2100) throw new ValidationError('Ogiltigt år');
  const y = { totalIncome: amount(input, 'total_income', 'totala intäkter'), purposePaid: amount(input, 'purpose_paid', 'till ändamålet'),
    fundraisingCosts: amount(input, 'fundraising_costs', 'insamlingskostnader'), adminCosts: amount(input, 'admin_costs', 'administrationskostnader') };
  if (y.totalIncome <= 0) throw new ValidationError('Ange årets totala intäkter');
  const acc = str(input, 'account_90', { max: 20 });
  if (acc && !/^90[\d\s-]{5,15}$/.test(acc)) throw new ValidationError('Ett 90-konto börjar på 90');
  await sql`INSERT INTO fundraising_years (company_id, year, total_income, purpose_paid, fundraising_costs, admin_costs, account_90)
    VALUES (${actor.companyId}, ${year}, ${y.totalIncome}, ${y.purposePaid}, ${y.fundraisingCosts}, ${y.adminCosts}, ${acc})
    ON CONFLICT (company_id, year) DO UPDATE SET total_income = EXCLUDED.total_income, purpose_paid = EXCLUDED.purpose_paid, fundraising_costs = EXCLUDED.fundraising_costs,
      admin_costs = EXCLUDED.admin_costs, account_90 = EXCLUDED.account_90`;
  await auditBy(sql, actor, 'save', 'fundraising_year', year, y);
  return shares({ year, ...y });
}

export async function addRegistration(actor: Actor, input: Record<string, unknown>) {
  const municipality = str(input, 'municipality', { required: true, label: 'Kommun', max: 100 });
  const from = date(input, 'valid_from', 'Gäller från'), to = date(input, 'valid_to', 'Gäller till');
  if (!validPeriod(from, to)) throw new ValidationError('En registrering gäller högst fem år');
  const [r] = await sql<{ id: number }[]>`INSERT INTO lottery_registrations (company_id, municipality, reference, valid_from, valid_to, controller)
    VALUES (${actor.companyId}, ${municipality}, ${str(input, 'reference', { max: 100 })}, ${from}, ${to}, ${str(input, 'controller', { max: 200 })}) RETURNING id`;
  await auditBy(sql, actor, 'create', 'lottery_registration', r.id, { municipality, from, to });
}

export async function addLottery(actor: Actor, input: Record<string, unknown>) {
  const regId = int(input, 'registration_id', 'Registrering');
  const name = str(input, 'name', { required: true, label: 'Lotteri', max: 200 });
  const drawn = date(input, 'drawn_on', 'Dragning');
  const stakes = amount(input, 'stakes', 'insatser'), prize = amount(input, 'prize_value', 'vinstvärde'), cash = amount(input, 'max_cash_prize', 'största kontanta vinst');
  if (stakes <= 0) throw new ValidationError('Ange insatsernas värde (sålda lotter)');
  const book = bool(input, 'book');
  const bank = book ? int(input, 'bank_account', 'Bankkonto') : 0;
  if (book && (bank < 1900 || bank > 1999)) throw new ValidationError('Välj ett bankkonto (19xx)');
  const iss = lotteryIssues({ stakes, prizeValue: prize, maxCashPrize: cash, year: Number(drawn.slice(0, 4)) });
  if (iss.length) throw new ValidationError(iss.map((i) => LOTTERY_ISSUE_LABELS[i]).join('. '));
  return sql.begin(async (tx) => {
    const [reg] = await tx<{ valid_from: string; valid_to: string }[]>`SELECT to_char(valid_from,'YYYY-MM-DD') AS valid_from, to_char(valid_to,'YYYY-MM-DD') AS valid_to
      FROM lottery_registrations WHERE id = ${regId} AND company_id = ${actor.companyId} FOR UPDATE`;
    if (!reg) throw new NotFoundError('Registreringen');
    if (drawn < reg.valid_from || drawn > reg.valid_to) throw new ValidationError('Dragningen ligger utanför registreringens giltighetstid');
    const [{ used }] = await tx<{ used: number }[]>`SELECT COALESCE(sum(stakes), 0)::float8 AS used FROM lotteries WHERE registration_id = ${regId}`;
    const limit = stakeLimit(Number(reg.valid_from.slice(0, 4)));
    if (used + stakes > limit) throw new ValidationError(`Insatserna överstiger 33 1/3 prisbasbelopp för registreringen – kvar ${((limit - used) / 100).toFixed(2).replace('.', ',')} kr. Vid högre omsättning krävs licens från Spelinspektionen`);
    const [l] = await tx<{ id: number }[]>`INSERT INTO lotteries (company_id, registration_id, name, drawn_on, stakes, prize_value, max_cash_prize)
      VALUES (${actor.companyId}, ${regId}, ${name}, ${drawn}, ${stakes}, ${prize}, ${cash}) RETURNING id`;
    if (book) {
      await tx`INSERT INTO accounts (company_id, number, name) VALUES (${actor.companyId}, ${LOTTERY_ACCOUNT}, 'Övriga ersättningar och intäkter (lotterier)') ON CONFLICT DO NOTHING`;
      const v = await createVoucher(tx, { actor, date: drawn, description: `Lotteri: ${name} – sålda lotter (momsfritt)`, lines: fromSigned([{ account: bank, amount: stakes }, { account: LOTTERY_ACCOUNT, amount: -stakes }]), sourceType: 'lottery', sourceId: l.id });
      await tx`UPDATE lotteries SET voucher_id = ${v.id} WHERE id = ${l.id}`;
    }
    await auditBy(tx, actor, 'create', 'lottery', l.id, { stakes, prize });
    return { prizePct: Math.round((prize / stakes) * 1000) / 10, left: limit - used - stakes };
  });
}

export async function markLotteryReported(actor: Actor, id: number, input: Record<string, unknown>) {
  const d = date(input, 'reported_on', 'Redovisad');
  const r = await sql`UPDATE lotteries SET reported_on = ${d} WHERE id = ${id} AND company_id = ${actor.companyId} AND reported_on IS NULL AND drawn_on <= ${d} RETURNING id`;
  if (!r.length) throw new ConflictError('Lotteriet finns inte, är redan redovisat eller är inte draget');
  await auditBy(sql, actor, 'reported', 'lottery', id, { date: d });
}

/** Att göra: dragna lotterier som inte redovisats till kontrollanten */
export async function todoCount(companyId: number) {
  const [{ n }] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM lotteries WHERE company_id = ${companyId} AND reported_on IS NULL AND drawn_on <= ${today()}::date`;
  return n;
}
