import 'server-only';
import { sql, type Tx } from '@/lib/db';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors';
import { auditBy } from '@/lib/server/audit';
import { createVoucher } from '@/lib/server/ledger';
import { fromSigned } from '@/lib/ledger-lines';
import { parseAmount } from '@/lib/money';
import { addDays, today } from '@/lib/format';
import { date, int, str } from './input';
import type { Actor } from './actor';
import { ACCOUNTS, FK_LATE_DAYS, fkPaidLines, friskRecognizeLines, friskSaleLines, periodEnd, slice, treatmentLines } from '@/lib/dental';

const NAMES: Record<number, string> = { [ACCOUNTS.treatment]: 'Tandvård, momsfri', [ACCOUNTS.frisk]: 'Frisktandvård, momsfri', [ACCOUNTS.fkReceivable]: 'Fordran Försäkringskassan, tandvårdsstöd', [ACCOUNTS.friskAdvance]: 'Förskott frisktandvård' };
const ensure = async (tx: Tx, companyId: number, lines: { account: number }[]) => { for (const l of lines) if (NAMES[l.account]) await tx`INSERT INTO accounts (company_id, number, name) VALUES (${companyId}, ${l.account}, ${NAMES[l.account]}) ON CONFLICT DO NOTHING`; };
const bankOf = (input: Record<string, unknown>) => { const b = int(input, 'bank_account', 'Bankkonto'); if (b < 1900 || b > 1999) throw new ValidationError('Välj ett bankkonto (19xx)'); return b; };
const amt = (input: Record<string, unknown>, k: string, label: string, required = true) => { const s = str(input, k); if (!s) { if (required) throw new ValidationError(`Ange ${label}`); return 0; } const a = parseAmount(s); if (a == null || a < 0 || (required && a === 0)) throw new ValidationError(`Ogiltigt belopp: ${label}`); return a; };
const past = (input: Record<string, unknown>, k: string, label: string) => { const d = date(input, k, label); if (d > today()) throw new ValidationError('Datum framåt i tiden'); return d; };

type Treatment = { id: number; patient: string; treated_on: string; fee: number; subsidy: number; fk_paid_on: string | null };
type Sub = { id: number; patient: string; total: number; months: number; start_on: string; recognized: number };
const SUB = sql`id, patient, total::float8 AS total, months, to_char(start_on,'YYYY-MM-DD') AS start_on, recognized`;

export async function overview(companyId: number) {
  const [treatments, subs] = await Promise.all([
    sql<Treatment[]>`SELECT id, patient, to_char(treated_on,'YYYY-MM-DD') AS treated_on, fee::float8 AS fee, subsidy::float8 AS subsidy, to_char(fk_paid_on,'YYYY-MM-DD') AS fk_paid_on
      FROM dental_treatments WHERE company_id = ${companyId} ORDER BY (subsidy > 0 AND fk_paid_on IS NULL) DESC, treated_on DESC, id DESC LIMIT 300`,
    sql<Sub[]>`SELECT ${SUB} FROM dental_subs WHERE company_id = ${companyId} ORDER BY (recognized < months) DESC, patient`,
  ]);
  const t = today(), late = addDays(t, -FK_LATE_DAYS);
  return {
    treatments: treatments.map((x) => ({ ...x, fkOpen: x.subsidy > 0 && !x.fk_paid_on, fkLate: x.subsidy > 0 && !x.fk_paid_on && x.treated_on < late })),
    subs: subs.map((s) => {
      const next = s.recognized < s.months ? periodEnd(s.start_on, s.recognized) : null;
      const left = s.total - Array.from({ length: s.recognized }, (_, i) => slice(s.total, s.months, i)).reduce((a, b) => a + b, 0);
      return { ...s, next, due: !!next && next <= t, nextAmount: next ? slice(s.total, s.months, s.recognized) : 0, left };
    }),
    fkOpen: treatments.filter((x) => x.subsidy > 0 && !x.fk_paid_on).reduce((s, x) => s + x.subsidy, 0),
  };
}

export async function addTreatment(actor: Actor, input: Record<string, unknown>) {
  const patient = str(input, 'patient', { required: true, label: 'Patient', max: 200 });
  const d = past(input, 'treated_on', 'Datum'); const fee = amt(input, 'fee', 'arvodet'); const subsidy = amt(input, 'subsidy', 'tandvårdsstödet', false);
  if (subsidy > fee) throw new ValidationError('Tandvårdsstödet kan inte vara större än arvodet');
  const bank = bankOf(input);
  return sql.begin(async (tx) => {
    const [row] = await tx<{ id: number }[]>`INSERT INTO dental_treatments (company_id, patient, treated_on, fee, subsidy) VALUES (${actor.companyId}, ${patient}, ${d}, ${fee}, ${subsidy}) RETURNING id`;
    const r = treatmentLines({ fee, subsidy, bank });
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `Tandvård, behandling nr ${row.id}`, lines: fromSigned(r.lines), sourceType: 'dental_treatment', sourceId: row.id });
    await tx`UPDATE dental_treatments SET voucher_id = ${v.id} WHERE id = ${row.id}`;
    await auditBy(tx, actor, 'create', 'dental_treatment', row.id, { fee, subsidy });
    return r.patient;
  });
}

/** Försäkringskassan har betalat ut tandvårdsstödet för behandlingen */
export async function fkPaid(actor: Actor, id: number, input: Record<string, unknown>) {
  const d = past(input, 'date', 'Datum'); const bank = bankOf(input);
  return sql.begin(async (tx) => {
    const [t] = await tx<Treatment[]>`SELECT id, patient, to_char(treated_on,'YYYY-MM-DD') AS treated_on, fee::float8 AS fee, subsidy::float8 AS subsidy, to_char(fk_paid_on,'YYYY-MM-DD') AS fk_paid_on
      FROM dental_treatments WHERE id = ${id} AND company_id = ${actor.companyId} FOR UPDATE`;
    if (!t) throw new NotFoundError('Behandlingen');
    if (!t.subsidy) throw new ValidationError('Behandlingen har inget tandvårdsstöd');
    if (t.fk_paid_on) throw new ConflictError('Stödet är redan utbetalt');
    if (d < t.treated_on) throw new ValidationError('Datum före behandlingen');
    const lines = fkPaidLines(t.subsidy, bank);
    await ensure(tx, actor.companyId, lines);
    await createVoucher(tx, { actor, date: d, description: `Tandvårdsstöd från Försäkringskassan, behandling nr ${id}`, lines: fromSigned(lines), sourceType: 'dental_fk_payment', sourceId: id });
    await tx`UPDATE dental_treatments SET fk_paid_on = ${d} WHERE id = ${id}`;
    await auditBy(tx, actor, 'fk_paid', 'dental_treatment', id, {});
    return t.subsidy;
  });
}

export async function addSub(actor: Actor, input: Record<string, unknown>) {
  const patient = str(input, 'patient', { required: true, label: 'Patient', max: 200 });
  const total = amt(input, 'total', 'beloppet'); const months = int(input, 'months', 'Antal månader');
  if (months < 1 || months > 60) throw new ValidationError('Avtalstiden ska vara 1–60 månader');
  const start = past(input, 'start_on', 'Startdatum'); const bank = bankOf(input);
  return sql.begin(async (tx) => {
    const [row] = await tx<{ id: number }[]>`INSERT INTO dental_subs (company_id, patient, total, months, start_on) VALUES (${actor.companyId}, ${patient}, ${total}, ${months}, ${start}) RETURNING id`;
    const lines = friskSaleLines(total, bank);
    await ensure(tx, actor.companyId, lines);
    const v = await createVoucher(tx, { actor, date: start, description: `Frisktandvård ${months} månader i förskott, avtal nr ${row.id}`, lines: fromSigned(lines), sourceType: 'dental_frisk', sourceId: row.id });
    await tx`UPDATE dental_subs SET voucher_id = ${v.id} WHERE id = ${row.id}`;
    await auditBy(tx, actor, 'create', 'dental_sub', row.id, { total, months });
  });
}

/** Intäktsför nästa avslutade abonnemangsmånad */
export async function recognizeSub(actor: Actor, id: number) {
  return sql.begin(async (tx) => {
    const [s] = await tx<Sub[]>`SELECT ${SUB} FROM dental_subs WHERE id = ${id} AND company_id = ${actor.companyId} FOR UPDATE`;
    if (!s) throw new NotFoundError('Abonnemanget');
    if (s.recognized >= s.months) throw new ConflictError('Hela abonnemanget är redan intäktsfört');
    const end = periodEnd(s.start_on, s.recognized);
    if (end > today()) throw new ValidationError(`Månaden är inte slut förrän ${end}`);
    const amount = slice(s.total, s.months, s.recognized);
    const lines = friskRecognizeLines(amount);
    await ensure(tx, actor.companyId, lines);
    await createVoucher(tx, { actor, date: end, description: `Frisktandvård månad ${s.recognized + 1} av ${s.months}, avtal nr ${id}`, lines: fromSigned(lines), sourceType: 'dental_frisk_recognize', sourceId: id });
    await tx`UPDATE dental_subs SET recognized = recognized + 1 WHERE id = ${id}`;
    await auditBy(tx, actor, 'recognize', 'dental_sub', id, { month: s.recognized + 1 });
    return amount;
  });
}

/** Att göra: tandvårdsstöd som Försäkringskassan inte betalat efter 30 dagar */
export async function todoCount(companyId: number) {
  const [r] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM dental_treatments WHERE company_id = ${companyId} AND subsidy > 0 AND fk_paid_on IS NULL AND treated_on < ${addDays(today(), -FK_LATE_DAYS)}`;
  return r.n;
}
