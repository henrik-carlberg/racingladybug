'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import * as svc from '@/lib/services/reviews';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const path = (cid: number) => `/c/${cid}/lon/samtal`;
const actorFor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'payroll' }));

export async function planAction(cid: number, fd: FormData) { const a = await actorFor(cid); await attempt(path(cid), () => svc.plan(a, form(fd))); done(path(cid), 'Samtalet är planerat'); }
export async function holdAction(cid: number, id: number, fd: FormData) { const a = await actorFor(cid); await attempt(path(cid), () => svc.hold(a, id, form(fd))); done(path(cid), 'Samtalet är registrerat'); }
export async function followUpAction(cid: number, goalId: number, fd: FormData) { const a = await actorFor(cid); await attempt(path(cid), () => svc.followUp(a, goalId, form(fd))); done(path(cid), 'Målet är uppföljt'); }
