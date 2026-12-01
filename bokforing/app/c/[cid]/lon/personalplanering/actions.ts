'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import * as svc from '@/lib/services/headcount';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const path = (cid: number) => `/c/${cid}/lon/personalplanering`;
const actorFor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'payroll' }));

export async function addAction(cid: number, fd: FormData) {
  const a = await actorFor(cid); await attempt(path(cid), () => svc.addChange(a, form(fd))); done(path(cid), 'Förändringen är tillagd i planen');
}
export async function removeAction(cid: number, id: number) {
  const a = await actorFor(cid); await attempt(path(cid), () => svc.removeChange(a, id)); done(path(cid), 'Förändringen är borttagen');
}
export async function settingsAction(cid: number, fd: FormData) {
  const a = await actorFor(cid); await attempt(path(cid), () => svc.saveSettings(a, form(fd))); done(path(cid), 'Antagandena är sparade');
}
export async function transferAction(cid: number) {
  await requireCompany(cid, { perm: 'ledger' });
  const a = await actorFor(cid);
  let r: Awaited<ReturnType<typeof svc.transfer>> | undefined;
  await attempt(path(cid), async () => { r = await svc.transfer(a); });
  done(path(cid), r ? `Budgeten är uppdaterad för ${r.months} månader${r.liq ? ` och ${r.items} poster är överförda till likviditetsprognosen` : ''}` : 'Klart');
}
