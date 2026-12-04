'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { kr } from '@/lib/format';
import { auction, extend, lend, redeem, settleSurplus } from '@/lib/services/pawn';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const path = (cid: number) => `/c/${cid}/pantbank`;
const actor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));
export async function lendAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Lånet är utbetalt – förfaller ${await lend(a, form(fd))}`; }); done(path(cid), m); }
export async function redeemAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const r = await redeem(a, id, form(fd)); m = `Panten är inlöst – ränta ${kr(r.interest)} kr, totalt ${kr(r.total)} kr`; }); done(path(cid), m); }
export async function extendAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const r = await extend(a, id, form(fd)); m = `Lånet är förlängt till ${r.due} – ränta ${kr(r.interest)} kr`; }); done(path(cid), m); }
export async function auctionAction(cid: number, id: number, fd: FormData) {
  const a = await actor(cid); let m = '';
  await attempt(path(cid), async () => { const r = await auction(a, id, form(fd)); m = r.surplus ? `Panten är såld – överskott ${kr(r.surplus)} kr till pantsättaren` : r.loss ? `Panten är såld – kreditförlust ${kr(r.loss)} kr` : 'Panten är såld – lån och ränta täcks exakt'; });
  done(path(cid), m);
}
export async function surplusAction(cid: number, id: number, fd: FormData) {
  const a = await actor(cid); let m = '';
  await attempt(path(cid), async () => { const s = await settleSurplus(a, id, form(fd)); m = fd.get('how') === 'paid' ? `Överskottet ${kr(s)} kr är utbetalt` : `Överskottet ${kr(s)} kr har tillfallit pantbanken`; });
  done(path(cid), m);
}
