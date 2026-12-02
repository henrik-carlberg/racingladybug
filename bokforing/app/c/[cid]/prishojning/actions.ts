'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import * as svc from '@/lib/services/price-increase';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const path = (cid: number) => `/c/${cid}/prishojning`;
const actorFor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'invoicing' }));

export async function createAction(cid: number, fd: FormData) {
  const a = await actorFor(cid); await attempt(path(cid), () => svc.create(a, form(fd))); done(path(cid), 'Prishöjningen är planerad');
}
export async function applyAction(cid: number, id: number) {
  const a = await actorFor(cid); let n = 0; await attempt(path(cid), async () => { n = await svc.apply(a, id); }); done(path(cid), `Prishöjningen är genomförd – ${n} priser är ändrade`);
}
export async function cancelAction(cid: number, id: number) {
  const a = await actorFor(cid); await attempt(path(cid), () => svc.cancel(a, id)); done(path(cid), 'Prishöjningen är avbruten');
}
export async function notifyAction(cid: number, id: number) {
  const a = await actorFor(cid); let n = 0; await attempt(path(cid), async () => { n = await svc.notify(a, id); }); done(path(cid), `${n} kunder är aviserade`);
}
