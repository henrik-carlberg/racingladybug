'use server';
import { redirect } from 'next/navigation';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import * as svc from '@/lib/services/late-interest';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const path = (cid: number) => `/c/${cid}/drojsmalsranta`;
const actorFor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'invoicing' }));

export async function invoiceAction(cid: number, customerId: number) {
  const a = await actorFor(cid); let id = 0;
  await attempt(path(cid), async () => { id = await svc.invoiceCustomer(a, customerId); });
  redirect(`/c/${cid}/fakturor/${id}?ok=${encodeURIComponent('Räntefakturan är skapad som utkast – granska och bokför')}`);
}
export async function waiveAction(cid: number, invoiceId: number) {
  const a = await actorFor(cid); await attempt(path(cid), () => svc.waive(a, invoiceId)); done(path(cid), 'Räntan är efterskänkt');
}
export async function settingsAction(cid: number, fd: FormData) {
  const a = await actorFor(cid); await attempt(path(cid), () => svc.saveSettings(a, form(fd))); done(path(cid), 'Inställningarna är sparade');
}
