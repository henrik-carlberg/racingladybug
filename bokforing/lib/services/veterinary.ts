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
import { ACCOUNTS, INSURER_WARN_DAYS, deniedLines, paidLines, visitLines } from '@/lib/veterinary';

const NAMES: Record<number, string> = { [ACCOUNTS.owner]: 'Kundfordringar', [ACCOUNTS.insurer]: 'Fordringar på djurförsäkringsbolag', [ACCOUNTS.services]: 'Veterinärtjänster, 25 % moms', [ACCOUNTS.drugs]: 'Läkemedel veterinär, 25 % moms', [ACCOUNTS.vat]: 'Utgående moms 25 %' };
const ensure = async (tx: Tx, companyId: number, lines: { account: number }[]) => { for (const l of lines) if (NAMES[l.account]) await tx`INSERT INTO accounts (company_id, number, name) VALUES (${companyId}, ${l.account}, ${NAMES[l.account]}) ON CONFLICT DO NOTHING`; };
const bankOf = (input: Record<string, unknown>) => { const b = int(input, 'bank_account', 'Bankkonto'); if (b < 1900 || b > 1999) throw new ValidationError('Välj ett bankkonto (19xx)'); return b; };
const amountOf = (input: Record<string, unknown>, k: string, label: string) => { const s = str(input, k); if (!s) return 0; const a = parseAmount(s); if (a == null || a < 0) throw new ValidationError(`Ogiltigt belopp: ${label}`); return a; };

type Patient = { id: number; owner: string; animal: string; species: string; insurer: string | null; fixed_excess: number; excess_pct: number };
type Visit = { id: number; patient_id: number; owner: string; animal: string; insurer: string | null; visit_on: string; note: string; services: number; drugs: number; vat: number; owner_part: number; insurer_part: number; owner_paid_on: string | null; insurer_paid_on: string | null; insurer_denied_on: string | null };
const V = sql`v.id, v.patient_id, p.owner, p.animal, p.insurer, to_char(v.visit_on,'YYYY-MM-DD') AS visit_on, v.note, v.services::float8 AS services, v.drugs::float8 AS drugs, v.vat::float8 AS vat,
  v.owner_part::float8 AS owner_part, v.insurer_part::float8 AS insurer_part, to_char(v.owner_paid_on,'YYYY-MM-DD') AS owner_paid_on, to_char(v.insurer_paid_on,'YYYY-MM-DD') AS insurer_paid_on, to_char(v.insurer_denied_on,'YYYY-MM-DD') AS insurer_denied_on`;

export async function overview(companyId: number) {
  const [patients, visits] = await Promise.all([
    sql<Patient[]>`SELECT id, owner, animal, species, insurer, fixed_excess::float8 AS fixed_excess, excess_pct FROM vet_patients WHERE company_id = ${companyId} ORDER BY owner, animal`,
    sql<Visit[]>`SELECT ${V} FROM vet_visits v JOIN vet_patients p ON p.id = v.patient_id WHERE v.company_id = ${companyId} ORDER BY v.visit_on DESC, v.id DESC LIMIT 500`,
  ]);
  const old = addDays(today(), -INSURER_WARN_DAYS);
  const rows = visits.map((v) => ({ ...v, insurerOpen: v.insurer_part > 0 && !v.insurer_paid_on && !v.insurer_denied_on, ownerOpen: v.owner_part > 0 && !v.owner_paid_on }))
    .map((v) => ({ ...v, insurerLate: v.insurerOpen && v.visit_on < old }));
  return { patients, visits: rows, insurerOpen: rows.filter((v) => v.insurerOpen).reduce((s, v) => s + v.insurer_part, 0), ownerOpen: rows.filter((v) => v.ownerOpen).reduce((s, v) => s + v.owner_part, 0) };
}

export async function addPatient(actor: Actor, input: Record<string, unknown>) {
  const owner = str(input, 'owner', { required: true, label: 'Djurägare', max: 200 });
  const animal = str(input, 'animal', { required: true, label: 'Djurets namn', max: 100 });
  const species = str(input, 'species', { max: 60 });
  const insurer = str(input, 'insurer', { max: 120 }) || null;
  const fixed = amountOf(input, 'fixed_excess', 'fast självrisk');
  const pct = optInt(input, 'excess_pct', 'Rörlig självrisk') ?? 0;
  if (pct < 0 || pct > 100) throw new ValidationError('Rörlig självrisk 0–100 %');
  const [r] = await sql<{ id: number }[]>`INSERT INTO vet_patients (company_id, owner, animal, species, insurer, fixed_excess, excess_pct) VALUES (${actor.companyId}, ${owner}, ${animal}, ${species}, ${insurer}, ${fixed}, ${pct}) RETURNING id`;
  await auditBy(sql, actor, 'create', 'vet_patient', r.id, { insured: !!insurer });
}

/** Besök: fakturan delas mellan djurägaren (självrisk) och försäkringsbolaget */
export async function addVisit(actor: Actor, patientId: number, input: Record<string, unknown>) {
  const d = date(input, 'visit_on', 'Besöksdatum');
  if (d > today()) throw new ValidationError('Besöket kan inte ligga i framtiden');
  const note = str(input, 'note', { max: 500 });
  const services = amountOf(input, 'services', 'behandling'), drugs = amountOf(input, 'drugs', 'läkemedel');
  if (services + drugs <= 0) throw new ValidationError('Ange behandling eller läkemedel');
  return sql.begin(async (tx) => {
    const [p] = await tx<Patient[]>`SELECT id, owner, animal, species, insurer, fixed_excess::float8 AS fixed_excess, excess_pct FROM vet_patients WHERE id = ${patientId} AND company_id = ${actor.companyId}`;
    if (!p) throw new NotFoundError('Patienten');
    const r = visitLines({ services, drugs, fixed: p.fixed_excess, pct: p.excess_pct, insured: !!p.insurer });
    const [v] = await tx<{ id: number }[]>`INSERT INTO vet_visits (company_id, patient_id, visit_on, note, services, drugs, vat, owner_part, insurer_part)
      VALUES (${actor.companyId}, ${patientId}, ${d}, ${note}, ${services}, ${drugs}, ${r.vat}, ${r.owner}, ${r.insurer}) RETURNING id`;
    await ensure(tx, actor.companyId, r.lines);
    const vo = await createVoucher(tx, { actor, date: d, description: `Veterinärbesök ${p.animal} (${p.owner})${r.insurer ? `, direktreglering ${p.insurer}` : ''}`, lines: fromSigned(r.lines), sourceType: 'vet_visit', sourceId: v.id });
    await tx`UPDATE vet_visits SET voucher_id = ${vo.id} WHERE id = ${v.id}`;
    await auditBy(tx, actor, 'create', 'vet_visit', v.id, { total: r.total, insurer: r.insurer });
    return r;
  });
}

const lock = async (tx: Tx, actor: Actor, id: number) => {
  const [v] = await tx<Visit[]>`SELECT ${V} FROM vet_visits v JOIN vet_patients p ON p.id = v.patient_id WHERE v.id = ${id} AND v.company_id = ${actor.companyId} FOR UPDATE OF v`;
  if (!v) throw new NotFoundError('Besöket');
  return v;
};

export async function markPaid(actor: Actor, id: number, input: Record<string, unknown>) {
  const from = str(input, 'from');
  if (from !== 'owner' && from !== 'insurer') throw new ValidationError('Välj betalare');
  const d = date(input, 'date', 'Datum'); const bank = bankOf(input);
  if (d > today()) throw new ValidationError('Datum framåt i tiden');
  return sql.begin(async (tx) => {
    const v = await lock(tx, actor, id);
    if (d < v.visit_on) throw new ValidationError('Datum före besöket');
    const amount = from === 'owner' ? v.owner_part : v.insurer_part;
    if (!amount) throw new ValidationError('Inget att betala');
    if (from === 'owner' ? v.owner_paid_on : v.insurer_paid_on || v.insurer_denied_on) throw new ConflictError('Redan reglerad');
    const lines = paidLines(from, amount, bank);
    await ensure(tx, actor.companyId, lines);
    await createVoucher(tx, { actor, date: d, description: `Inbetalning ${from === 'owner' ? v.owner : v.insurer} för ${v.animal} ${v.visit_on}`, lines: fromSigned(lines), sourceType: 'vet_payment', sourceId: id });
    if (from === 'owner') await tx`UPDATE vet_visits SET owner_paid_on = ${d} WHERE id = ${id}`;
    else await tx`UPDATE vet_visits SET insurer_paid_on = ${d} WHERE id = ${id}`;
    await auditBy(tx, actor, 'paid', 'vet_visit', id, { from, amount });
    return amount;
  });
}

/** Försäkringsbolaget nekar: deras del faktureras djurägaren */
export async function deny(actor: Actor, id: number, input: Record<string, unknown>) {
  const d = date(input, 'date', 'Datum');
  if (d > today()) throw new ValidationError('Datum framåt i tiden');
  return sql.begin(async (tx) => {
    const v = await lock(tx, actor, id);
    if (!v.insurer_part) throw new ValidationError('Ingen försäkringsdel');
    if (d < v.visit_on) throw new ValidationError('Datum före besöket');
    if (v.insurer_paid_on || v.insurer_denied_on) throw new ConflictError('Försäkringsdelen är redan reglerad');
    if (v.owner_paid_on) throw new ConflictError('Djurägaren har redan betalat sin del – registrera en ny inbetalning i kundreskontran');
    const lines = deniedLines(v.insurer_part);
    await ensure(tx, actor.companyId, lines);
    await createVoucher(tx, { actor, date: d, description: `${v.insurer} nekade ersättning för ${v.animal} ${v.visit_on} – faktureras djurägaren`, lines: fromSigned(lines), sourceType: 'vet_denied', sourceId: id });
    await tx`UPDATE vet_visits SET insurer_denied_on = ${d}, owner_part = owner_part + insurer_part, insurer_part = 0 WHERE id = ${id}`;
    await auditBy(tx, actor, 'denied', 'vet_visit', id, { amount: v.insurer_part });
    return v.insurer_part;
  });
}

/** Att göra: försäkringsersättningar som är obetalda efter 30 dagar */
export async function todoCount(companyId: number) {
  const [r] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM vet_visits WHERE company_id = ${companyId} AND insurer_part > 0 AND insurer_paid_on IS NULL AND insurer_denied_on IS NULL AND visit_on < ${addDays(today(), -INSURER_WARN_DAYS)}`;
  return r.n;
}
