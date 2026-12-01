'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import * as svc from '@/lib/services/attest-limits';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const path = (cid: number) => `/c/${cid}/installningar/attestordning`;
const actorFor = async (cid: number) => userActor(await requireCompany(cid, { owner: true }));

export async function limitAction(cid: number, fd: FormData) {
  const a = await actorFor(cid); await attempt(path(cid), () => svc.setLimit(a, form(fd))); done(path(cid), 'Attesträtten är sparad');
}
export async function delegateAction(cid: number, fd: FormData) {
  const a = await actorFor(cid); await attempt(path(cid), () => svc.delegate(a, form(fd))); done(path(cid), 'Ersättaren är upplagd');
}
export async function removeDelegationAction(cid: number, id: number) {
  const a = await actorFor(cid); await attempt(path(cid), () => svc.removeDelegation(a, id)); done(path(cid), 'Ersättningen är borttagen');
}
