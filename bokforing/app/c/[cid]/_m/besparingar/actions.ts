'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import * as svc from '@/lib/services/savings';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const path = (cid: number) => `/c/${cid}/besparingar`;
const actorFor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));

export async function addAction(cid: number, fd: FormData) {
  const a = await actorFor(cid); await attempt(path(cid), () => svc.addAction(a, form(fd))); done(path(cid), 'Åtgärden är tillagd');
}
export async function statusAction(cid: number, id: number, status: string, fd: FormData) {
  const a = await actorFor(cid); await attempt(path(cid), () => svc.setStatus(a, id, status, form(fd))); done(path(cid), 'Åtgärden är uppdaterad');
}
