'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import * as svc from '@/lib/services/nps';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const path = (cid: number) => `/c/${cid}/kunder/nps`;
const actorFor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'invoicing' }));

export async function sendAction(cid: number, fd: FormData) {
  const a = await actorFor(cid); let url = '';
  await attempt(path(cid), async () => { url = (await svc.sendTo(a, Number(fd.get('customer_id')) || 0)).url; });
  done(path(cid), `Enkäten är skickad – länk: ${url}`);
}
export async function followAction(cid: number, id: number, fd: FormData) {
  const a = await actorFor(cid); await attempt(path(cid), () => svc.followUp(a, id, form(fd))); done(path(cid), 'Uppföljningen är registrerad');
}
export async function settingsAction(cid: number, fd: FormData) {
  const a = await actorFor(cid); await attempt(path(cid), () => svc.saveSettings(a, form(fd))); done(path(cid), 'Inställningarna är sparade');
}
