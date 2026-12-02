import 'server-only';
import { sql } from '@/lib/db';
import { NotFoundError, ValidationError } from '@/lib/errors';
import { auditBy } from '@/lib/server/audit';
import { today } from '@/lib/format';
import { CHECKLIST, autoDone, neededKinds, type ChecklistKind } from '@/lib/employee-checklists';
import { enabledModules } from '@/lib/modules/enabled';
import type { Actor } from './actor';
import { str } from './input';

/** Skapar de checklistor som behövs (idempotent) och returnerar dem med status per punkt */
export async function overview(companyId: number, ensure = true) {
  const t = today();
  const emps = await sql<{ id: number; name: string; start: string | null; end: string | null; tax_set: boolean; bank_set: boolean; equipment: number; keys_out: number; has_login: boolean }[]>`
    SELECT e.id, e.first_name || ' ' || e.last_name AS name, to_char(e.employment_start,'YYYY-MM-DD') AS start, to_char(e.employment_end,'YYYY-MM-DD') AS "end",
      (e.tax_mode IS NOT NULL AND (e.tax_table IS NOT NULL OR e.tax_percent IS NOT NULL)) AS tax_set, (COALESCE(e.bank_account, '') <> '') AS bank_set,
      (SELECT count(*)::int FROM it_equipment q WHERE q.company_id = e.company_id AND q.employee_id = e.id AND q.status = 'in_use') AS equipment,
      (SELECT count(*)::int FROM key_items k WHERE k.company_id = e.company_id AND k.employee_id = e.id AND k.status = 'in_use') AS keys_out,
      (e.user_id IS NOT NULL AND EXISTS (SELECT 1 FROM memberships m WHERE m.user_id = e.user_id AND m.company_id = e.company_id)) AS has_login
    FROM employees e WHERE e.company_id = ${companyId} ORDER BY e.last_name, e.first_name`;
  // Med HR-modulen påslagen används HR-processens checklista (onboarding/offboarding) när en sådan finns – ingen dubbel lista
  const hrOn = (await enabledModules(companyId)).some((m) => m.id === 'hr');
  const hr = hrOn ? await sql<{ id: number; employee_id: number; type: 'onboarding' | 'offboarding'; status: string; effective_date: string | null }[]>`SELECT id, employee_id, type, status,
    to_char(effective_date,'YYYY-MM-DD') AS effective_date FROM hr_processes WHERE company_id = ${companyId} AND type IN ('onboarding', 'offboarding') AND status <> 'cancelled' ORDER BY id DESC` : [];
  const hrFor = (employeeId: number, kind: ChecklistKind) => hr.find((p) => p.employee_id === employeeId && p.type === (kind === 'start' ? 'onboarding' : 'offboarding'));
  if (ensure) for (const e of emps) for (const kind of neededKinds(e, t)) {
    if (kind === 'end' && e.end && e.end < new Date(Date.parse(t) - 180 * 864e5).toISOString().slice(0, 10)) continue; // gamla avslut skapas inte i efterhand
    if (hrFor(e.id, kind)) continue;
    await sql`INSERT INTO employee_checklists (company_id, employee_id, kind) VALUES (${companyId}, ${e.id}, ${kind}) ON CONFLICT (employee_id, kind) DO NOTHING`;
  }
  const lists = await sql<{ id: number; employee_id: number; kind: ChecklistKind }[]>`SELECT id, employee_id, kind FROM employee_checklists WHERE company_id = ${companyId} ORDER BY kind DESC, id`;
  const items = await sql<{ checklist_id: number; key: string; done_at: Date | null; note: string }[]>`SELECT i.checklist_id, i.key, i.done_at, i.note FROM employee_checklist_items i
    JOIN employee_checklists c ON c.id = i.checklist_id WHERE c.company_id = ${companyId}`;
  const hrTasks = hr.length ? await sql<{ process_id: number; title: string; done: boolean }[]>`SELECT process_id, title, done FROM hr_tasks WHERE process_id IN ${sql(hr.map((p) => p.id))} ORDER BY process_id, position` : [];
  const factsOf = (e: (typeof emps)[number]) => ({ taxSet: e.tax_set, bankSet: e.bank_set, equipmentAssigned: e.equipment, hasLogin: e.has_login, keysOut: e.keys_out });
  const fromHr = hr.flatMap((p) => {
    const e = emps.find((x) => x.id === p.employee_id); if (!e) return [];
    const kind: ChecklistKind = p.type === 'onboarding' ? 'start' : 'end';
    const autos = CHECKLIST[kind].filter((i) => i.auto).map((i) => ({ ...i, done: !!autoDone(kind, i.key, factsOf(e)), auto: true, note: '' }));
    const tasks = hrTasks.filter((x) => x.process_id === p.id).map((x, n) => ({ key: `hr${n}`, title: x.title, done: x.done, auto: false, note: '', link: undefined as string | undefined }));
    const rows = [...tasks, ...autos];
    return [{ id: p.id, source: 'hr' as const, href: `/c/${companyId}/m/hr/process/${p.id}`, kind, employeeId: e.id, employee: e.name, date: p.effective_date ?? (kind === 'start' ? e.start : e.end), items: rows, open: rows.filter((r) => !r.done).length }];
  });
  const out = lists.filter((l) => !hrFor(l.employee_id, l.kind)).map((l) => {
    const e = emps.find((x) => x.id === l.employee_id)!;
    const facts = { taxSet: e.tax_set, bankSet: e.bank_set, equipmentAssigned: e.equipment, hasLogin: e.has_login, keysOut: e.keys_out };
    const rows = CHECKLIST[l.kind].map((it) => {
      const auto = autoDone(l.kind, it.key, facts), manual = items.find((m) => m.checklist_id === l.id && m.key === it.key);
      return { ...it, done: auto ?? !!manual?.done_at, auto: auto != null, note: manual?.note ?? '' };
    });
    return { id: l.id, source: 'own' as const, href: null as string | null, kind: l.kind, employeeId: e.id, employee: e.name, date: l.kind === 'start' ? e.start : e.end, items: rows, open: rows.filter((r) => !r.done).length };
  });
  const all = [...out, ...fromHr];
  return { lists: all, open: all.filter((l) => l.open > 0), hrOn };
}

/** Öppna punkter i checklistor där datumet har passerat (för att göra-listan) */
export async function todoCount(companyId: number) {
  const t = today();
  return (await overview(companyId, false)).lists.filter((l) => l.open > 0 && l.date && l.date <= t).length;
}

export async function mark(actor: Actor, checklistId: number, key: string, input: Record<string, unknown>) {
  const [c] = await sql<{ kind: ChecklistKind }[]>`SELECT kind FROM employee_checklists WHERE id = ${checklistId} AND company_id = ${actor.companyId}`;
  if (!c) throw new NotFoundError('Checklistan');
  const item = CHECKLIST[c.kind].find((i) => i.key === key);
  if (!item) throw new ValidationError('Okänd punkt');
  if (item.auto) throw new ValidationError('Punkten kontrolleras automatiskt mot registren');
  const done = String(input.done ?? '1') === '1';
  await sql`INSERT INTO employee_checklist_items (checklist_id, key, done_at, done_by, note) VALUES (${checklistId}, ${key}, ${done ? new Date() : null}, ${actor.userId}, ${str(input, 'note', { max: 500 })})
    ON CONFLICT (checklist_id, key) DO UPDATE SET done_at = EXCLUDED.done_at, done_by = EXCLUDED.done_by, note = EXCLUDED.note`;
  await auditBy(sql, actor, done ? 'check' : 'uncheck', 'employee_checklist', checklistId);
}

/** Daglig körning: skapar checklistor för alla bolag med anställda som börjat nyligen eller har slutdatum */
export async function ensureAll() {
  const cs = await sql<{ company_id: number }[]>`SELECT DISTINCT company_id FROM employees WHERE employment_end IS NOT NULL OR employment_start >= current_date - 90`;
  for (const c of cs) { try { await overview(c.company_id, true); } catch { /* nästa bolag */ } }
  return cs.length;
}
