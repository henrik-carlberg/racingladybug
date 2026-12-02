'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import * as svc from '@/lib/services/rehab';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const path = (cid: number) => `/c/${cid}/lon/rehabilitering`;
const actorFor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'payroll' }));
export async function startAction(cid: number, fd: FormData) { const a = await actorFor(cid); await attempt(path(cid), () => svc.startPlan(a, form(fd))); done(path(cid), 'Planen är upprättad'); }
export async function actionAction(cid: number, planId: number, fd: FormData) { const a = await actorFor(cid); await attempt(path(cid), () => svc.addAction(a, planId, form(fd))); done(path(cid), 'Åtgärden är tillagd'); }
export async function doneAction(cid: number, actionId: number) { const a = await actorFor(cid); await attempt(path(cid), () => svc.doneAction(a, actionId)); done(path(cid), 'Åtgärden är klar'); }
export async function closeAction(cid: number, planId: number) { const a = await actorFor(cid); await attempt(path(cid), () => svc.closePlan(a, planId)); done(path(cid), 'Planen är avslutad'); }
