'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { changeLease, endLease, register } from '@/lib/services/leasehold';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const path = (cid: number) => `/c/${cid}/anlaggningar/annans-fastighet`;
const actor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));
export async function registerAction(cid: number, fd: FormData) {
  const a = await actor(cid);
  let msg = '';
  await attempt(path(cid), async () => { const r = await register(a, form(fd)); msg = `Hyresgästanpassningen är registrerad – skrivs av på ${r.life} månader${r.capped ? ' (begränsat av hyrestiden)' : ''}`; });
  done(path(cid), msg);
}
export async function leaseAction(cid: number, id: number, fd: FormData) {
  const a = await actor(cid);
  let msg = '';
  await attempt(path(cid), async () => { const r = await changeLease(a, id, form(fd)); msg = `Hyrestiden är ändrad – avskrivningstid ${r.life} månader`; });
  done(path(cid), msg);
}
export async function endAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); await attempt(path(cid), () => endLease(a, id, form(fd))); done(path(cid), 'Kvarvarande värde är utrangerat'); }
