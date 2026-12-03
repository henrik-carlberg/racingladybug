'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { addToRun, saveRules } from '@/lib/services/parental-pay';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const path = (cid: number) => `/c/${cid}/lon/foraldralon`;
export async function rulesAction(cid: number, fd: FormData) { const a = userActor(await requireCompany(cid, { perm: 'payroll' })); await attempt(path(cid), () => saveRules(a, form(fd))); done(path(cid), 'Reglerna är sparade'); }
export async function payAction(cid: number, eid: number, month: string, fd: FormData) { const a = userActor(await requireCompany(cid, { perm: 'payroll' })); await attempt(path(cid), () => addToRun(a, eid, String(month), form(fd))); done(path(cid), 'Föräldralönen är lagd på lönekörningen'); }
