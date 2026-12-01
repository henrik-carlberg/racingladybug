'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import * as svc from '@/lib/services/covenants';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const path = (cid: number) => `/c/${cid}/finansiering/kovenanter`;
const actorFor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));

export async function addAction(cid: number, fd: FormData) {
  const a = await actorFor(cid); await attempt(path(cid), () => svc.add(a, form(fd))); done(path(cid), 'Villkoret är sparat');
}
export async function removeAction(cid: number, id: number) {
  const a = await actorFor(cid); await attempt(path(cid), () => svc.remove(a, id)); done(path(cid), 'Villkoret är borttaget');
}
export async function certificateAction(cid: number, fd: FormData) {
  const a = await actorFor(cid); await attempt(path(cid), () => svc.certificate(a, form(fd))); done(path(cid), 'Kovenantintyget är skickat för signering');
}
