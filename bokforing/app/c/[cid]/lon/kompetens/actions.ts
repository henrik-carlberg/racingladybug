'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import * as svc from '@/lib/services/competence';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const path = (cid: number) => `/c/${cid}/lon/kompetens`;
const actorFor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'payroll' }));
const run = (msg: string, fn: (a: Awaited<ReturnType<typeof actorFor>>, f: Record<string, string>) => Promise<unknown>) => async (cid: number, fd: FormData) => {
  const a = await actorFor(cid); await attempt(path(cid), () => fn(a, form(fd) as Record<string, string>)); done(path(cid), msg);
};
export async function competencyAction(cid: number, fd: FormData) { return run('Kompetensen är sparad', svc.addCompetency)(cid, fd); }
export async function roleAction(cid: number, fd: FormData) { return run('Rollen är sparad', svc.addRole)(cid, fd); }
export async function requirementAction(cid: number, fd: FormData) { return run('Kravet är sparat', svc.setRequirement)(cid, fd); }
export async function employeeRoleAction(cid: number, fd: FormData) { return run('Rollen är kopplad', svc.setEmployeeRole)(cid, fd); }
export async function levelAction(cid: number, fd: FormData) { return run('Nivån är sparad', svc.setLevel)(cid, fd); }
