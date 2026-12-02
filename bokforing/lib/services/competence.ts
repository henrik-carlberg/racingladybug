import 'server-only';
import { sql } from '@/lib/db';
import { NotFoundError, ValidationError } from '@/lib/errors';
import { auditBy } from '@/lib/server/audit';
import { today } from '@/lib/format';
import { gaps, levels, singles, type Holding } from '@/lib/competence';
import type { Actor } from './actor';
import { str } from './input';

export async function overview(companyId: number) {
  const t = today();
  const competencies = await sql<{ id: number; name: string; training_title: string }[]>`SELECT id, name, training_title FROM competencies WHERE company_id = ${companyId} ORDER BY name`;
  const roles = await sql<{ id: number; name: string }[]>`SELECT id, name FROM competence_roles WHERE company_id = ${companyId} ORDER BY name`;
  const requirements = await sql<{ role: number; competency: number; min: number }[]>`SELECT r.role_id AS role, r.competency_id AS competency, r.min_level AS min FROM role_requirements r JOIN competence_roles cr ON cr.id = r.role_id WHERE cr.company_id = ${companyId}`;
  const employees = await sql<{ id: number; name: string }[]>`SELECT id, first_name || ' ' || last_name AS name FROM employees WHERE company_id = ${companyId} AND active ORDER BY last_name, first_name`;
  const empRoles = await sql<{ employee: number; role: number }[]>`SELECT er.employee_id AS employee, er.role_id AS role FROM employee_roles er JOIN employees e ON e.id = er.employee_id WHERE e.company_id = ${companyId}`;
  const manual = await sql<Holding[]>`SELECT ec.employee_id AS employee, ec.competency_id AS competency, ec.level, to_char(ec.valid_until,'YYYY-MM-DD') AS "validUntil" FROM employee_competencies ec JOIN employees e ON e.id = ec.employee_id WHERE e.company_id = ${companyId}`;
  // Utbildning/certifikat med kompetensens titel ger nivå 2 så länge det gäller
  const viaTraining = await sql<Holding[]>`SELECT t.employee_id AS employee, c.id AS competency, 2 AS level, to_char(t.valid_until,'YYYY-MM-DD') AS "validUntil"
    FROM trainings t JOIN competencies c ON c.company_id = t.company_id AND c.training_title <> '' AND lower(t.title) = lower(c.training_title) WHERE t.company_id = ${companyId}`;
  const lv = levels([...manual, ...viaTraining], t);
  const emps = employees.map((e) => ({ ...e, roles: empRoles.filter((r) => r.employee === e.id).map((r) => r.role) }));
  const gapList = gaps({ employees: emps, requirements, levels: lv });
  const required = new Set(requirements.map((r) => r.competency));
  const single = singles({ competencies: competencies.map((c) => c.id), required, levels: lv, employees: employees.map((e) => e.id) });
  const expiring = [...manual, ...viaTraining].filter((h) => h.validUntil && h.validUntil >= t && h.validUntil <= new Date(Date.parse(t) + 90 * 864e5).toISOString().slice(0, 10));
  const name = (id: number) => competencies.find((c) => c.id === id)?.name ?? '?', ename = (id: number) => employees.find((e) => e.id === id)?.name ?? '?';
  return { competencies, roles, requirements, employees: emps, levels: Object.fromEntries(lv), gaps: gapList.map((g) => ({ ...g, name: name(g.competency), employeeName: ename(g.employee), training: competencies.find((c) => c.id === g.competency)?.training_title ?? '' })),
    singles: single.map((s) => ({ ...s, name: name(s.competency), holderNames: s.holders.map(ename) })), expiring: expiring.map((h) => ({ ...h, name: name(h.competency), employeeName: ename(h.employee) })) };
}

const own = async (companyId: number, table: 'competencies' | 'competence_roles', id: number) => {
  const r = table === 'competencies' ? await sql`SELECT 1 FROM competencies WHERE id = ${id} AND company_id = ${companyId}` : await sql`SELECT 1 FROM competence_roles WHERE id = ${id} AND company_id = ${companyId}`;
  if (!r.length) throw new NotFoundError(table === 'competencies' ? 'Kompetensen' : 'Rollen');
};
const ownEmployee = async (companyId: number, id: number) => { const [e] = await sql`SELECT 1 FROM employees WHERE id = ${id} AND company_id = ${companyId}`; if (!e) throw new NotFoundError('Den anställda'); };

export async function addCompetency(actor: Actor, input: Record<string, unknown>) {
  await sql`INSERT INTO competencies ${sql({ company_id: actor.companyId, name: str(input, 'name', { required: true, label: 'Kompetens', max: 150 }), training_title: str(input, 'training_title', { max: 200 }) })} ON CONFLICT (company_id, name) DO UPDATE SET training_title = EXCLUDED.training_title`;
}
export async function addRole(actor: Actor, input: Record<string, unknown>) {
  await sql`INSERT INTO competence_roles ${sql({ company_id: actor.companyId, name: str(input, 'name', { required: true, label: 'Roll', max: 150 }) })} ON CONFLICT DO NOTHING`;
}
export async function setRequirement(actor: Actor, input: Record<string, unknown>) {
  const role = Number(input.role_id), comp = Number(input.competency_id), lvl = Number(input.min_level);
  await own(actor.companyId, 'competence_roles', role); await own(actor.companyId, 'competencies', comp);
  if (lvl === 0) { await sql`DELETE FROM role_requirements WHERE role_id = ${role} AND competency_id = ${comp}`; return; }
  if (![1, 2, 3].includes(lvl)) throw new ValidationError('Ogiltig nivå');
  await sql`INSERT INTO role_requirements (role_id, competency_id, min_level) VALUES (${role}, ${comp}, ${lvl}) ON CONFLICT (role_id, competency_id) DO UPDATE SET min_level = EXCLUDED.min_level`;
}
export async function setEmployeeRole(actor: Actor, input: Record<string, unknown>) {
  const emp = Number(input.employee_id), role = Number(input.role_id);
  await ownEmployee(actor.companyId, emp); await own(actor.companyId, 'competence_roles', role);
  if (input.remove === '1') await sql`DELETE FROM employee_roles WHERE employee_id = ${emp} AND role_id = ${role}`;
  else await sql`INSERT INTO employee_roles (employee_id, role_id) VALUES (${emp}, ${role}) ON CONFLICT DO NOTHING`;
}
export async function setLevel(actor: Actor, input: Record<string, unknown>) {
  const emp = Number(input.employee_id), comp = Number(input.competency_id), lvl = Number(input.level);
  await ownEmployee(actor.companyId, emp); await own(actor.companyId, 'competencies', comp);
  const vu = String(input.valid_until ?? '');
  if (vu && !/^\d{4}-\d{2}-\d{2}$/.test(vu)) throw new ValidationError('Ogiltigt datum');
  if (lvl === 0) await sql`DELETE FROM employee_competencies WHERE employee_id = ${emp} AND competency_id = ${comp}`;
  else if ([1, 2, 3].includes(lvl)) await sql`INSERT INTO employee_competencies (employee_id, competency_id, level, valid_until) VALUES (${emp}, ${comp}, ${lvl}, ${vu || null}) ON CONFLICT (employee_id, competency_id) DO UPDATE SET level = EXCLUDED.level, valid_until = EXCLUDED.valid_until`;
  else throw new ValidationError('Ogiltig nivå');
  await auditBy(sql, actor, 'level', 'competence', emp, { comp, lvl });
}
