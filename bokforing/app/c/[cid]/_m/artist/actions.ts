'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { kr } from '@/lib/format';
import { addTour, buyMerch, gig, paid, royalty, sellMerch, tourCost } from '@/lib/services/music';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const actor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));
const path = (cid: number) => `/c/${cid}/artist`;
export async function tourAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Turnén ${await addTour(a, form(fd))} är tillagd`; }); done(path(cid), m); }
export async function gigAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Gaget är fakturerat – ${kr(await gig(a, form(fd)))} kr inkl. moms`; }); done(path(cid), m); }
export async function paidAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Gaget är betalt – ${kr(await paid(a, id, form(fd)))} kr`; }); done(path(cid), m); }
export async function royaltyAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const v = await royalty(a, form(fd)); m = `Ersättningen är bokförd${v ? ` – moms ${kr(v)} kr` : ' utan moms'}`; }); done(path(cid), m); }
export async function buyAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Inköpet är bokfört på lager – ${kr(await buyMerch(a, form(fd)))} kr exkl. moms`; }); done(path(cid), m); }
export async function sellAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Försäljningen är bokförd – moms ${kr(await sellMerch(a, form(fd)))} kr`; }); done(path(cid), m); }
export async function costAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Turnékostnaden är bokförd – ${kr(await tourCost(a, id, form(fd)))} kr exkl. moms`; }); done(path(cid), m); }
