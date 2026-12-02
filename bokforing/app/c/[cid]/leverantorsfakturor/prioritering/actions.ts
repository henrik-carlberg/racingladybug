'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import * as svc from '@/lib/services/payment-priority';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const path = (cid: number) => `/c/${cid}/leverantorsfakturor/prioritering`;
const actorFor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'payments' }));

export async function priorityAction(cid: number, supplierId: number, fd: FormData) {
  const a = await actorFor(cid); await attempt(path(cid), () => svc.setPriority(a, supplierId, String(fd.get('priority') ?? ''))); done(path(cid), 'Prioriteten är sparad');
}
export async function requestAction(cid: number, fd: FormData) {
  const a = await actorFor(cid); let n = 0; await attempt(path(cid), async () => { n = await svc.requestDeferral(a, form(fd)); }); done(path(cid), `Anstånd är begärt för ${n} fakturor`);
}
export async function answerAction(cid: number, id: number, agreed: boolean) {
  const a = await actorFor(cid); await attempt(path(cid), () => svc.answer(a, id, agreed)); done(path(cid), agreed ? 'Förfallodagen är flyttad' : 'Svaret är registrerat');
}
