'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { kr } from '@/lib/format';
import { addCost, addDog, deposit, depreciate, litter, refund, retire, sell } from '@/lib/services/kennel';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const actor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));
const path = (cid: number) => `/c/${cid}/kennel`;
export async function dogAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Avelsdjuret är bokfört – ${kr(await addDog(a, form(fd)))} kr`; }); done(path(cid), m); }
export async function depAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Avskrivningen är bokförd – ${kr(await depreciate(a, form(fd)))} kr`; }); done(path(cid), m); }
export async function retireAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const d = await retire(a, id, form(fd)); m = `Avelsdjuret är avyttrat – ${d >= 0 ? 'vinst' : 'förlust'} ${kr(Math.abs(d))} kr`; }); done(path(cid), m); }
export async function litterAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Kullen ${await litter(a, form(fd))} är registrerad`; }); done(path(cid), m); }
export async function costAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Kostnaden är bokförd på kullen – ${kr(await addCost(a, id, form(fd)))} kr exkl. moms`; }); done(path(cid), m); }
export async function depositAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Handpenningen är bokförd – moms ${kr(await deposit(a, id, form(fd)))} kr`; }); done(path(cid), m); }
export async function refundAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Handpenningen är återbetald – ${kr(await refund(a, id, form(fd)))} kr`; }); done(path(cid), m); }
export async function sellAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const r = await sell(a, id, form(fd)); m = `Valpen är såld – moms ${kr(r.vat)} kr, uppfödningskostnad ${kr(r.cogs)} kr`; }); done(path(cid), m); }
