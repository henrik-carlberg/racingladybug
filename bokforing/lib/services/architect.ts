import 'server-only';
import { sql, type Tx } from '@/lib/db';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors';
import { auditBy } from '@/lib/server/audit';
import { createVoucher } from '@/lib/server/ledger';
import { fromSigned } from '@/lib/ledger-lines';
import { parseAmount } from '@/lib/money';
import { kr, today } from '@/lib/format';
import { date, str } from './input';
import type { Actor } from './actor';
import { ACCOUNTS, PHASES, completion, earned, invoiceLines, overBudget, parseHours, recognizeLines, type Phase } from '@/lib/architect';

const NAMES: Record<number, string> = { [ACCOUNTS.fees]: 'Arkitekttjänster, 25 % moms', [ACCOUNTS.wip]: 'Pågående uppdrag (upparbetat minus fakturerat)', [ACCOUNTS.vat25]: 'Utgående moms 25 %', [ACCOUNTS.receivable]: 'Kundfordringar' };
const ensure = async (tx: Tx, companyId: number, lines: { account: number }[]) => { for (const l of lines) if (NAMES[l.account]) await tx`INSERT INTO accounts (company_id, number, name) VALUES (${companyId}, ${l.account}, ${NAMES[l.account]}) ON CONFLICT DO NOTHING`; };
const amt = (input: Record<string, unknown>, k: string, label: string, required = true) => { const s = str(input, k); if (!s) { if (required) throw new ValidationError(`Ange ${label}`); return 0; } const a = parseAmount(s); if (a == null || a < 0 || (required && a === 0)) throw new ValidationError(`Ogiltigt belopp: ${label}`); return a; };
const past = (input: Record<string, unknown>, k: string, label: string) => { const d = date(input, k, label); if (d > today()) throw new ValidationError('Datum framåt i tiden'); return d; };

type Ph = { id: number; assignment_id: number; phase: Phase; fixed: boolean; fee: number; rate: number; budget_hours: number; recognized: number; invoiced: number; done: boolean };
const PH = sql`id, assignment_id, phase, fixed, fee::float8 AS fee, rate::float8 AS rate, budget_hours::float8 AS budget_hours, recognized::float8 AS recognized, invoiced::float8 AS invoiced, done`;
const PHX = sql`p.id, p.assignment_id, p.phase, p.fixed, p.fee::float8 AS fee, p.rate::float8 AS rate, p.budget_hours::float8 AS budget_hours, p.recognized::float8 AS recognized, p.invoiced::float8 AS invoiced, p.done`;
const ORDER = Object.keys(PHASES);

async function phaseStats(db: Tx | typeof sql, ids: number[]) {
  if (!ids.length) return new Map<number, { hours: number; open: number; changes: number }>();
  const rows = await db<{ id: number; hours: number; open: number; changes: number }[]>`SELECT p.id,
    coalesce((SELECT sum(hours) FROM arch_hours WHERE phase_id = p.id),0)::float8 AS hours,
    coalesce((SELECT sum(hours) FROM arch_hours WHERE phase_id = p.id AND invoice_id IS NULL),0)::float8 AS open,
    coalesce((SELECT sum(amount) FROM arch_changes WHERE phase_id = p.id),0)::float8 AS changes
    FROM arch_phases p WHERE p.id IN ${db(ids)}`;
  return new Map(rows.map((r) => [r.id, r]));
}

export async function overview(companyId: number) {
  const [assignments, phases] = await Promise.all([
    sql<{ id: number; client: string; name: string; created_on: string }[]>`SELECT id, client, name, to_char(created_on,'YYYY-MM-DD') AS created_on FROM arch_assignments WHERE company_id = ${companyId} ORDER BY created_on DESC, id DESC LIMIT 50`,
    sql<Ph[]>`SELECT ${PH} FROM arch_phases WHERE company_id = ${companyId}`,
  ]);
  const stats = await phaseStats(sql, phases.map((p) => p.id));
  const [{ last }] = await sql<{ last: string | null }[]>`SELECT to_char(max(day),'YYYY-MM-DD') AS last FROM arch_recognitions WHERE company_id = ${companyId}`;
  let pending = 0;
  const rows = phases.map((p) => {
    const s = stats.get(p.id) ?? { hours: 0, open: 0, changes: 0 };
    const pm = completion(s.hours, p.budget_hours, p.done);
    const target = p.fixed ? earned(p.fee, s.changes, pm) : 0;
    if (p.fixed) pending += target - p.recognized;
    return { ...p, ...s, permille: pm, target, over: overBudget(s.hours, p.budget_hours), left: p.fixed ? p.fee + s.changes - p.invoiced : 0 };
  });
  return {
    assignments: assignments.map((a) => ({ ...a, phases: rows.filter((p) => p.assignment_id === a.id).sort((x, y) => ORDER.indexOf(x.phase) - ORDER.indexOf(y.phase)) })),
    pending, lastRecognition: last,
  };
}

export async function createAssignment(actor: Actor, input: Record<string, unknown>) {
  const client = str(input, 'client', { required: true, label: 'Beställare', max: 200 }); const name = str(input, 'name', { required: true, label: 'Uppdrag', max: 200 });
  const ins = await sql<{ id: number }[]>`INSERT INTO arch_assignments (company_id, client, name, created_on) VALUES (${actor.companyId}, ${client}, ${name}, ${today()}) ON CONFLICT (company_id, name) DO NOTHING RETURNING id`;
  if (!ins.length) throw new ConflictError('Det finns redan ett uppdrag med det namnet');
  await auditBy(sql, actor, 'create', 'arch_assignment', ins[0].id, {});
  return name;
}

export async function addPhase(actor: Actor, assignmentId: number, input: Record<string, unknown>) {
  const phase = str(input, 'phase') as Phase; if (!(phase in PHASES)) throw new ValidationError('Välj fas');
  const fixed = str(input, 'pricing') === 'fixed';
  const fee = fixed ? amt(input, 'fee', 'arvodet exklusive moms') : 0; const rate = fixed ? 0 : amt(input, 'rate', 'timpriset exklusive moms');
  const bs = str(input, 'budget_hours'); const budget = bs ? parseHours(bs) : 0;
  if (budget == null) throw new ValidationError('Ogiltig timbudget');
  if (fixed && !budget) throw new ValidationError('En fas med fast arvode behöver en timbudget för färdiggraden');
  const [a] = await sql`SELECT 1 FROM arch_assignments WHERE id = ${assignmentId} AND company_id = ${actor.companyId}`;
  if (!a) throw new NotFoundError('Uppdraget');
  const ins = await sql<{ id: number }[]>`INSERT INTO arch_phases (company_id, assignment_id, phase, fixed, fee, rate, budget_hours) VALUES (${actor.companyId}, ${assignmentId}, ${phase}, ${fixed}, ${fee}, ${rate}, ${budget})
    ON CONFLICT (assignment_id, phase) DO NOTHING RETURNING id`;
  if (!ins.length) throw new ConflictError('Fasen finns redan i uppdraget');
  await auditBy(sql, actor, 'create', 'arch_phase', ins[0].id, { phase, fixed, fee, rate, budget });
  return PHASES[phase];
}

const lockPhase = async (tx: Tx, actor: Actor, id: number) => {
  const [p] = await tx<Ph[]>`SELECT ${PHX} FROM arch_phases p WHERE p.id = ${id} AND p.company_id = ${actor.companyId} FOR UPDATE`;
  if (!p) throw new NotFoundError('Fasen');
  return p;
};

export async function reportHours(actor: Actor, id: number, input: Record<string, unknown>) {
  const person = str(input, 'person', { required: true, label: 'Medarbetare', max: 100 }); const d = past(input, 'day', 'Datum');
  const hours = parseHours(str(input, 'hours')); if (hours == null || hours > 24) throw new ValidationError('Ange timmar (högst 24 per rad)');
  return sql.begin(async (tx) => {
    const p = await lockPhase(tx, actor, id);
    if (p.done) throw new ConflictError('Fasen är avslutad');
    await tx`INSERT INTO arch_hours (company_id, phase_id, day, person, hours) VALUES (${actor.companyId}, ${id}, ${d}, ${person}, ${hours})`;
    await auditBy(tx, actor, 'hours', 'arch_phase', id, { hours });
    const s = (await phaseStats(tx, [id])).get(id)!;
    return { hours, over: overBudget(s.hours, p.budget_hours) };
  });
}

export async function addChange(actor: Actor, id: number, input: Record<string, unknown>) {
  const description = str(input, 'description', { required: true, label: 'Beskrivning', max: 200 }); const amount = amt(input, 'amount', 'ÄTA-beloppet exklusive moms'); const d = past(input, 'day', 'Datum');
  return sql.begin(async (tx) => {
    const p = await lockPhase(tx, actor, id);
    if (!p.fixed) throw new ValidationError('ÄTA läggs på faser med fast arvode – på löpande räkning faktureras timmarna');
    if (p.done) throw new ConflictError('Fasen är avslutad');
    await tx`INSERT INTO arch_changes (company_id, phase_id, day, description, amount) VALUES (${actor.companyId}, ${id}, ${d}, ${description}, ${amount})`;
    await auditBy(tx, actor, 'change', 'arch_phase', id, { amount });
    return amount;
  });
}

export async function invoicePhase(actor: Actor, id: number, input: Record<string, unknown>) {
  const d = past(input, 'date', 'Fakturadatum');
  return sql.begin(async (tx) => {
    const p = await lockPhase(tx, actor, id);
    const [a] = await tx<{ client: string; name: string }[]>`SELECT client, name FROM arch_assignments WHERE id = ${p.assignment_id}`;
    let net: number, hourIds: number[] = [];
    if (p.fixed) {
      net = amt(input, 'net', 'fakturabeloppet exklusive moms');
      const s = (await phaseStats(tx, [id])).get(id)!;
      if (p.invoiced + net > p.fee + s.changes) throw new ValidationError(`Det går bara att fakturera ${kr(p.fee + s.changes - p.invoiced)} kr till på fasen`);
    } else {
      const hs = await tx<{ id: number; hours: number }[]>`SELECT id, hours::float8 AS hours FROM arch_hours WHERE phase_id = ${id} AND invoice_id IS NULL AND day <= ${d} FOR UPDATE`;
      if (!hs.length) throw new ValidationError('Det finns inga ofakturerade timmar');
      hourIds = hs.map((h) => h.id);
      net = Math.round(hs.reduce((s, h) => s + h.hours, 0) * p.rate);
    }
    const r = invoiceLines(net, p.fixed);
    const ins = await tx<{ id: number }[]>`INSERT INTO arch_invoices (company_id, phase_id, day, net, vat) VALUES (${actor.companyId}, ${id}, ${d}, ${net}, ${r.vat}) RETURNING id`;
    if (hourIds.length) await tx`UPDATE arch_hours SET invoice_id = ${ins[0].id} WHERE id IN ${tx(hourIds)}`;
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `${a.name}, ${PHASES[p.phase].toLowerCase()}: ${a.client}`, lines: fromSigned(r.lines), sourceType: 'arch_invoice', sourceId: ins[0].id });
    await tx`UPDATE arch_invoices SET voucher_id = ${v.id} WHERE id = ${ins[0].id}`;
    await tx`UPDATE arch_phases SET invoiced = invoiced + ${net} WHERE id = ${id}`;
    await auditBy(tx, actor, 'invoice', 'arch_phase', id, { net });
    return net + r.vat;
  });
}

export async function finishPhase(actor: Actor, id: number) {
  return sql.begin(async (tx) => {
    const p = await lockPhase(tx, actor, id);
    if (p.done) throw new ConflictError('Fasen är redan avslutad');
    await tx`UPDATE arch_phases SET done = true WHERE id = ${id}`;
    await auditBy(tx, actor, 'finish', 'arch_phase', id, {});
    return PHASES[p.phase];
  });
}

/** Successiv vinstavräkning: alla fasta faser stäms av mot färdiggraden och ändringen bokas */
export async function recognize(actor: Actor, input: Record<string, unknown>) {
  const d = past(input, 'date', 'Datum');
  return sql.begin(async (tx) => {
    await tx`SELECT pg_advisory_xact_lock(hashtext(${'arch_rec:' + actor.companyId}))`;
    const [{ last }] = await tx<{ last: string | null }[]>`SELECT to_char(max(day),'YYYY-MM-DD') AS last FROM arch_recognitions WHERE company_id = ${actor.companyId}`;
    if (last && d < last) throw new ValidationError(`Senaste avräkningen gjordes ${last} – välj samma eller ett senare datum`);
    const [{ lastHour }] = await tx<{ lastHour: string | null }[]>`SELECT to_char(max(h.day),'YYYY-MM-DD') AS "lastHour" FROM arch_hours h JOIN arch_phases p ON p.id = h.phase_id WHERE p.company_id = ${actor.companyId} AND p.fixed`;
    if (lastHour && d < lastHour) throw new ValidationError(`Det finns tid rapporterad ${lastHour} – avräkna tidigast det datumet`);
    const phases = await tx<Ph[]>`SELECT ${PH} FROM arch_phases WHERE company_id = ${actor.companyId} AND fixed FOR UPDATE`;
    const stats = await phaseStats(tx, phases.map((p) => p.id));
    let total = 0;
    const changes: { id: number; target: number }[] = [];
    for (const p of phases) {
      const s = stats.get(p.id)!;
      const target = earned(p.fee, s.changes, completion(s.hours, p.budget_hours, p.done));
      if (target !== p.recognized) { total += target - p.recognized; changes.push({ id: p.id, target }); }
    }
    if (!changes.length) throw new ValidationError('Det finns inget nytt att avräkna');
    const ins = await tx<{ id: number }[]>`INSERT INTO arch_recognitions (company_id, day, amount) VALUES (${actor.companyId}, ${d}, ${total}) RETURNING id`;
    for (const c of changes) await tx`UPDATE arch_phases SET recognized = ${c.target} WHERE id = ${c.id}`;
    const lines = recognizeLines(total);
    if (lines.length) {
      await ensure(tx, actor.companyId, lines);
      const v = await createVoucher(tx, { actor, date: d, description: 'Successiv vinstavräkning arkitektuppdrag', lines: fromSigned(lines), sourceType: 'arch_recognize', sourceId: ins[0].id });
      await tx`UPDATE arch_recognitions SET voucher_id = ${v.id} WHERE id = ${ins[0].id}`;
    }
    await auditBy(tx, actor, 'recognize', 'arch_recognition', ins[0].id, { total, phases: changes.length });
    return total;
  });
}

/** Att göra: faser som dragit över timbudgeten och inte är avslutade */
export async function todoCount(companyId: number) {
  const [r] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM arch_phases p WHERE company_id = ${companyId} AND NOT done AND budget_hours > 0
    AND (SELECT coalesce(sum(hours),0) FROM arch_hours WHERE phase_id = p.id) > budget_hours`;
  return r.n;
}
