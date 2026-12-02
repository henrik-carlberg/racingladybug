'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { addRound, complete } from '@/lib/services/safety-rounds';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const path = (cid: number) => `/c/${cid}/arbetsmiljo/skyddsronder`;
export async function roundAction(cid: number, fd: FormData) { const a = userActor(await requireCompany(cid, { perm: 'payroll' })); await attempt(path(cid), () => addRound(a, form(fd))); done(path(cid), 'Ronden är planerad'); }
export async function completeAction(cid: number, id: number, fd: FormData) { const a = userActor(await requireCompany(cid, { perm: 'payroll' })); await attempt(path(cid), () => complete(a, id, form(fd))); done(path(cid), 'Ronden är registrerad'); }
