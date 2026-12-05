'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { kr } from '@/lib/format';
import { consign, returnLot, sell, settle } from '@/lib/services/auction-house';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const actor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));
const path = (cid: number) => `/c/${cid}/auktionsfirma`;
export async function consignAction(cid: number, fd: FormData) { const a = await actor(cid); await attempt(path(cid), () => consign(a, form(fd))); done(path(cid), 'Föremålet är inlämnat'); }
export async function sellAction(cid: number, id: number, fd: FormData) {
  const a = await actor(cid); let m = '';
  await attempt(path(cid), async () => { const r = await sell(a, id, form(fd)); m = `Försäljningen är bokförd – köparen betalar ${kr(r.buyerPays)} kr, moms ${kr(r.vat)} kr, till inlämnaren ${kr(r.share)} kr${r.resaleRight ? `, följerätt ${kr(r.resaleRight)} kr` : ''}`; });
  done(path(cid), m);
}
export async function returnAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); await attempt(path(cid), () => returnLot(a, id, form(fd))); done(path(cid), 'Föremålet är återlämnat till inlämnaren'); }
export async function settleAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Avräkningen ${kr(await settle(a, id, form(fd)))} kr är utbetald till inlämnaren`; }); done(path(cid), m); }
