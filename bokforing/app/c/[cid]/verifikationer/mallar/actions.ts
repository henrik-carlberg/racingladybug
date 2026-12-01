'use server';
import { redirect } from 'next/navigation';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import * as svc from '@/lib/services/voucher-templates';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const path = (cid: number) => `/c/${cid}/verifikationer/mallar`;
const actorFor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));

export async function createAction(cid: number, fd: FormData) {
  const a = await actorFor(cid); await attempt(path(cid), () => svc.create(a, form(fd))); done(path(cid), 'Mallen är sparad');
}
export async function fromVoucherAction(cid: number, voucherId: number, fd: FormData) {
  const a = await actorFor(cid); await attempt(`/c/${cid}/verifikationer/${voucherId}`, () => svc.fromVoucher(a, voucherId, String(fd.get('name') ?? '').trim())); done(path(cid), 'Mallen är sparad');
}
export async function updateAction(cid: number, id: number, fd: FormData) {
  const a = await actorFor(cid); await attempt(path(cid), () => svc.update(a, id, form(fd))); done(path(cid), 'Schemat är sparat');
}
export async function removeAction(cid: number, id: number) {
  const a = await actorFor(cid); await attempt(path(cid), () => svc.remove(a, id)); done(path(cid), 'Mallen är borttagen');
}
export async function useAction(cid: number, id: number, fd: FormData) {
  const a = await actorFor(cid); let vid = 0;
  await attempt(path(cid), async () => { vid = await svc.use(a, id, form(fd)); });
  redirect(`/c/${cid}/verifikationer/${vid}?ok=${encodeURIComponent('Verifikationen är bokförd från mallen')}`);
}
export async function confirmAction(cid: number, runId: number) {
  const a = await actorFor(cid); await attempt(path(cid), () => svc.confirmRun(a, runId)); done(path(cid), 'Verifikationen är bokförd');
}
export async function skipAction(cid: number, runId: number) {
  const a = await actorFor(cid); await attempt(path(cid), () => svc.skipRun(a, runId)); done(path(cid), 'Tillfället är hoppat över');
}
