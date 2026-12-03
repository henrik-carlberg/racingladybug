'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { kr } from '@/lib/format';
import { addCost, addPackage, book } from '@/lib/services/travel-vmb';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const path = (cid: number) => `/c/${cid}/vmb/resor`;
const actor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));
export async function packageAction(cid: number, fd: FormData) { const a = await actor(cid); await attempt(path(cid), () => addPackage(a, form(fd))); done(path(cid), 'Resan är registrerad'); }
export async function costAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); await attempt(path(cid), () => addCost(a, id, form(fd))); done(path(cid), 'Kostnaden är tillagd'); }
export async function bookAction(cid: number, id: number, fd: FormData) {
  const a = await actor(cid); let m = '';
  await attempt(path(cid), async () => { const s = await book(a, id, form(fd)); m = `Resan är bokförd – marginal ${kr(s.margin)} kr, moms ${kr(s.vat)} kr, beskattningsunderlag ${kr(s.base)} kr${s.exempt ? `, undantaget (utanför EU) ${kr(s.exempt)} kr` : ''}`; });
  done(path(cid), m);
}
