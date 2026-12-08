'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { kr } from '@/lib/format';
import { collect, create, fitting, notice, paySurplus, ready, sellUncollected } from '@/lib/services/tailor';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const actor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));
const path = (cid: number) => `/c/${cid}/skradderi`;
export async function createAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Beställningen av ${await create(a, form(fd))} är registrerad`; }); done(path(cid), m); }
export async function fittingAction(cid: number, id: number) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Provning ${await fitting(a, id)} är noterad`; }); done(path(cid), m); }
export async function readyAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `${await ready(a, id, form(fd))} är klar att hämta`; }); done(path(cid), m); }
export async function collectAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Plagget är hämtat – kvar att betala ${kr(await collect(a, id, form(fd)))} kr`; }); done(path(cid), m); }
export async function noticeAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Underrättelsen är noterad – plagget får säljas från ${await notice(a, id, form(fd))}`; }); done(path(cid), m); }
export async function sellAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const s = await sellUncollected(a, id, form(fd)); m = s ? `Plagget är sålt – ${kr(s)} kr ska betalas till kunden` : 'Plagget är sålt'; }); done(path(cid), m); }
export async function surplusAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `${kr(await paySurplus(a, id, form(fd)))} kr är utbetalt till kunden`; }); done(path(cid), m); }
