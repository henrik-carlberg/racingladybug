'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { kr } from '@/lib/format';
import { addItem, computeAndSave, reclaim } from '@/lib/services/foreign-tax';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const path = (cid: number, y: number) => `/c/${cid}/skatt/utlandsk-skatt?year=${y}`;
const actor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));
export async function itemAction(cid: number, y: number, fd: FormData) { const a = await actor(cid); await attempt(path(cid, y), () => addItem(a, y, form(fd))); done(path(cid, y), 'Inkomsten är registrerad'); }
export async function reclaimAction(cid: number, y: number, id: number, fd: FormData) { const a = await actor(cid); await attempt(path(cid, y), () => reclaim(a, id, form(fd))); done(path(cid, y), 'Återkravet är sparat'); }
export async function computeAction(cid: number, y: number, fd: FormData) {
  const a = await actor(cid);
  let msg = '';
  await attempt(path(cid, y), async () => { const r = await computeAndSave(a, y, form(fd)); msg = `Spärrbelopp ${kr(r.limit)} kr – avräknas ${kr(r.credited)} kr, sparas ${kr(r.carry)} kr`; });
  done(path(cid, y), msg);
}
