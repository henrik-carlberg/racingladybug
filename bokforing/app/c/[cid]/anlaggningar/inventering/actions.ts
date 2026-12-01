'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import * as svc from '@/lib/services/asset-count';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const path = (cid: number) => `/c/${cid}/anlaggningar/inventering`;
const actorFor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));

export async function startAction(cid: number, fd: FormData) {
  const a = await actorFor(cid); await attempt(path(cid), () => svc.start(a, form(fd))); done(path(cid), 'Inventeringen är påbörjad');
}
export async function markAction(cid: number, countId: number, assetId: number, fd: FormData) {
  const a = await actorFor(cid); await attempt(path(cid), () => svc.mark(a, countId, assetId, form(fd))); done(path(cid), 'Tillgången är kontrollerad');
}
export async function detailsAction(cid: number, assetId: number, fd: FormData) {
  const a = await actorFor(cid); await attempt(path(cid), () => svc.setDetails(a, assetId, form(fd))); done(path(cid), 'Uppgifterna är sparade');
}
export async function closeAction(cid: number, countId: number, fd: FormData) {
  const a = await actorFor(cid); await attempt(path(cid), () => svc.close(a, countId, form(fd))); done(path(cid), 'Inventeringen är avslutad och protokollet skickat för signering');
}
export async function scrapAction(cid: number, countId: number, fd: FormData) {
  const a = await actorFor(cid); let n = 0; await attempt(path(cid), async () => { n = await svc.scrapMissing(a, countId, form(fd)); }); done(path(cid), `${n} saknade tillgångar är utrangerade`);
}
export async function scanAction(cid: number, tag: string) {
  const a = await actorFor(cid); let name = '';
  await attempt(`/c/${cid}/anlaggningar/inventering/skanna?tag=${encodeURIComponent(tag)}`, async () => { name = await svc.scan(a, tag); });
  done(`/c/${cid}/anlaggningar/inventering/skanna?tag=${encodeURIComponent(tag)}`, `${name} är markerad som funnen`);
}
