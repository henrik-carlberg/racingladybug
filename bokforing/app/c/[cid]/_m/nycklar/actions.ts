'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import * as svc from '@/lib/services/keys';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const path = (cid: number) => `/c/${cid}/nycklar`;
const actorFor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'payroll' }));
export async function addAction(cid: number, fd: FormData) { const a = await actorFor(cid); await attempt(path(cid), () => svc.add(a, form(fd))); done(path(cid), 'Nyckeln är tillagd'); }
export async function issueAction(cid: number, id: number, fd: FormData) { const a = await actorFor(cid); await attempt(path(cid), () => svc.issue(a, id, form(fd))); done(path(cid), 'Nyckeln är utlämnad'); }
export async function receiptAction(cid: number, id: number) { const a = await actorFor(cid); await attempt(path(cid), () => svc.setReceipt(a, id)); done(path(cid), 'Kvittensen är registrerad'); }
export async function returnAction(cid: number, id: number) { const a = await actorFor(cid); await attempt(path(cid), () => svc.giveBack(a, id)); done(path(cid), 'Nyckeln är återlämnad'); }
export async function lostAction(cid: number, id: number) { const a = await actorFor(cid); await attempt(path(cid), () => svc.giveBack(a, id, true)); done(path(cid), 'Nyckeln är registrerad som borttappad'); }
