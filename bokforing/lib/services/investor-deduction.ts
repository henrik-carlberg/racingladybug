import 'server-only';
import { sql } from '@/lib/db';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors';
import { auditBy } from '@/lib/server/audit';
import { parseAmount } from '@/lib/money';
import { addDays, today } from '@/lib/format';
import { companyChecks, deduction, holdUntil, investorOk, kuDue, recapture, validPnr } from '@/lib/investor-deduction';
import { bool, date, int, str } from './input';
import type { Actor } from './actor';

type IssueRow = { id: number; name: string; paid_year: number; avg_employees: number; turnover: number; balance_total: number; payroll_base: number; main_business: boolean; difficulty: boolean; listed: boolean; ku_submitted_on: string | null };
type SubRow = { id: number; issue_id: number; investor: string; pnr: string; shares: number; paid: number; paid_on: string; votes_pct: number; disposed_on: string | null; value_transfer: number };

export async function overview(companyId: number) {
  const [issues, subs] = await Promise.all([
    sql<IssueRow[]>`SELECT id, name, paid_year, avg_employees::float8 AS avg_employees, turnover::float8 AS turnover, balance_total::float8 AS balance_total, payroll_base::float8 AS payroll_base,
        main_business, difficulty, listed, to_char(ku_submitted_on,'YYYY-MM-DD') AS ku_submitted_on FROM investor_issues WHERE company_id = ${companyId} ORDER BY paid_year DESC, id DESC`,
    sql<SubRow[]>`SELECT id, issue_id, investor, pnr, shares, paid::float8 AS paid, to_char(paid_on,'YYYY-MM-DD') AS paid_on, votes_pct::float8 AS votes_pct, to_char(disposed_on,'YYYY-MM-DD') AS disposed_on,
        value_transfer::float8 AS value_transfer FROM investor_subscriptions WHERE company_id = ${companyId} ORDER BY paid_on, id`,
  ]);
  const t = today();
  // Belopp per år (alla emissioner under betalningsåret räknas mot företagets 20 mnkr och mot investerarens tak)
  const raisedByYear = new Map<number, number>();
  for (const s of subs) { const y = issues.find((i) => i.id === s.issue_id)!.paid_year; raisedByYear.set(y, (raisedByYear.get(y) ?? 0) + s.paid); }
  const out = issues.map((i) => {
    const mine = subs.filter((s) => s.issue_id === i.id);
    const checks = companyChecks({ avgEmployees: i.avg_employees, turnover: i.turnover, balanceTotal: i.balance_total, payrollBase: i.payroll_base, mainBusiness: i.main_business, difficulty: i.difficulty, listed: i.listed }, raisedByYear.get(i.paid_year) ?? 0);
    const qualifies = checks.every((c) => c.ok);
    // Underlag per investerare (KU28): summerat per personnummer över årets förvärv i företaget
    const byPnr = new Map<string, { investor: string; pnr: string; paid: number; ok: boolean }>();
    for (const s of subs.filter((x) => issues.find((j) => j.id === x.issue_id)!.paid_year === i.paid_year)) {
      const e = byPnr.get(s.pnr) ?? { investor: s.investor, pnr: s.pnr, paid: 0, ok: true };
      e.paid += s.paid; e.ok = e.ok && investorOk({ votesPct: s.votes_pct }); byPnr.set(s.pnr, e);
    }
    const rows = mine.map((s) => {
      const tot = byPnr.get(s.pnr)!;
      const full = qualifies && tot.ok ? deduction(tot.paid) : 0;
      // Fördela investerarens avdrag på förvärven i proportion till betalt belopp
      const share = tot.paid ? Math.round(full * s.paid / tot.paid) : 0;
      return { ...s, deduction: share, votesOk: investorOk({ votesPct: s.votes_pct }), recapture: recapture({ disposedOn: s.disposed_on, valueTransfer: s.value_transfer }, i.paid_year) };
    });
    const due = kuDue(i.paid_year);
    return { ...i, checks, qualifies, subs: rows, raised: mine.reduce((s, x) => s + x.paid, 0), deductionTotal: rows.reduce((s, x) => s + x.deduction, 0), kuDue: due, holdUntil: holdUntil(i.paid_year),
      kuLate: qualifies && !i.ku_submitted_on && rows.length > 0 && t > due, kuSoon: qualifies && !i.ku_submitted_on && rows.length > 0 && t <= due && i.paid_year < Number(t.slice(0, 4)) };
  });
  return { issues: out, recaptures: out.flatMap((i) => i.subs.filter((s) => s.recapture)).length };
}

export async function addIssue(actor: Actor, input: Record<string, unknown>) {
  const name = str(input, 'name', { required: true, label: 'Emission', max: 200 });
  const year = int(input, 'paid_year', 'Betalningsår');
  if (year < 2013 || year > 2100) throw new ValidationError('Ogiltigt betalningsår');
  const amt = (k: string, label: string) => { const v = parseAmount(str(input, k) || '0'); if (v == null || v < 0) throw new ValidationError(`Ogiltigt belopp: ${label}`); return v; };
  const emp = Number(String(input.avg_employees ?? '0').replace(',', '.'));
  if (!Number.isFinite(emp) || emp < 0 || emp > 100000) throw new ValidationError('Ogiltigt medelantal anställda');
  const [r] = await sql<{ id: number }[]>`INSERT INTO investor_issues (company_id, name, paid_year, avg_employees, turnover, balance_total, payroll_base, main_business, difficulty, listed)
    VALUES (${actor.companyId}, ${name}, ${year}, ${emp}, ${amt('turnover', 'nettoomsättning')}, ${amt('balance_total', 'balansomslutning')}, ${amt('payroll_base', 'löneunderlag')},
      ${bool(input, 'main_business')}, ${bool(input, 'difficulty')}, ${bool(input, 'listed')}) RETURNING id`;
  await auditBy(sql, actor, 'create', 'investor_issue', r.id, { name, year });
  return r.id;
}

export async function addSubscription(actor: Actor, issueId: number, input: Record<string, unknown>) {
  const investor = str(input, 'investor', { required: true, label: 'Investerare', max: 200 });
  const pnr = str(input, 'pnr', { required: true, label: 'Personnummer', max: 13 }).replace(/\D/g, '');
  if (pnr.length !== 12 || !validPnr(pnr)) throw new ValidationError('Ange investerarens personnummer med tolv siffror (bara fysiska personer får investeraravdrag)');
  const shares = int(input, 'shares', 'Antal aktier');
  if (shares <= 0) throw new ValidationError('Ange antal aktier');
  const paid = parseAmount(str(input, 'paid'));
  if (paid == null || paid <= 0) throw new ValidationError('Ange betalt belopp');
  const paidOn = date(input, 'paid_on', 'Betalningsdag');
  const votes = Number(String(input.votes_pct ?? '0').replace(',', '.'));
  if (!Number.isFinite(votes) || votes < 0 || votes > 100) throw new ValidationError('Ogiltig röstandel');
  const [i] = await sql<{ paid_year: number }[]>`SELECT paid_year FROM investor_issues WHERE id = ${issueId} AND company_id = ${actor.companyId}`;
  if (!i) throw new NotFoundError('Emissionen');
  if (Number(paidOn.slice(0, 4)) !== i.paid_year) throw new ValidationError(`Betalningen ska ske under betalningsåret ${i.paid_year}`);
  const [r] = await sql<{ id: number }[]>`INSERT INTO investor_subscriptions (company_id, issue_id, investor, pnr, shares, paid, paid_on, votes_pct)
    VALUES (${actor.companyId}, ${issueId}, ${investor}, ${pnr}, ${shares}, ${paid}, ${paidOn}, ${votes}) RETURNING id`;
  await auditBy(sql, actor, 'create', 'investor_subscription', r.id, { issueId, paid });
  return { votesOk: investorOk({ votesPct: votes }) };
}

/** Avyttring eller värdeöverföring – underlag för återföring hos investeraren */
export async function event(actor: Actor, id: number, input: Record<string, unknown>) {
  const disposed = date(input, 'disposed_on', 'Avyttrad', false) || null;
  const transfer = parseAmount(str(input, 'value_transfer') || '0');
  if (transfer == null || transfer < 0) throw new ValidationError('Ogiltig värdeöverföring');
  if (!disposed && !transfer) throw new ValidationError('Ange avyttringsdag eller värdeöverföring');
  const r = await sql`UPDATE investor_subscriptions SET disposed_on = COALESCE(${disposed}::date, disposed_on), value_transfer = value_transfer + ${transfer}
    WHERE id = ${id} AND company_id = ${actor.companyId} AND (${disposed}::date IS NULL OR ${disposed}::date >= paid_on) RETURNING id`;
  if (!r.length) throw new NotFoundError('Förvärvet (eller så är avyttringen före betalningen)');
  await auditBy(sql, actor, 'event', 'investor_subscription', id, { disposed, transfer });
}

export async function markKu(actor: Actor, id: number, input: Record<string, unknown>) {
  const d = date(input, 'ku_submitted_on', 'Lämnad');
  const r = await sql`UPDATE investor_issues SET ku_submitted_on = ${d} WHERE id = ${id} AND company_id = ${actor.companyId} AND ku_submitted_on IS NULL RETURNING id`;
  if (!r.length) throw new ConflictError('Emissionen finns inte eller kontrolluppgiften är redan lämnad');
  await auditBy(sql, actor, 'ku28', 'investor_issue', id, { date: d });
}

/** Att göra: KU28 som förfaller inom 30 dagar eller har förfallit */
export async function todoCount(companyId: number) {
  const t = today(), soon = addDays(t, 30);
  const [{ n }] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM investor_issues i WHERE i.company_id = ${companyId} AND i.ku_submitted_on IS NULL
    AND make_date(i.paid_year + 1, 1, 31) <= ${soon}::date AND EXISTS (SELECT 1 FROM investor_subscriptions s WHERE s.issue_id = i.id)`;
  return n;
}
