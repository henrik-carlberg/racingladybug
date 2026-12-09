'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { kr } from '@/lib/format';
import { addBike, day, depreciate, giveBack, rent } from '@/lib/services/bike';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const actor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));
const path = (cid: number) => `/c/${cid}/cykel`;
export async function dayAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Dagskassan är bokförd – moms ${kr(await day(a, form(fd)))} kr`; }); done(path(cid), m); }
export async function bikeAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Hyrcykeln är bokförd – ${kr(await addBike(a, form(fd)))} kr`; }); done(path(cid), m); }
export async function depAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Avskrivningen är bokförd – ${kr(await depreciate(a, form(fd)))} kr`; }); done(path(cid), m); }
export async function rentAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Uthyrningen är bokförd – moms ${kr(await rent(a, form(fd)))} kr`; }); done(path(cid), m); }
export async function returnAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Cykeln är återlämnad – ${kr(await giveBack(a, id, form(fd)))} kr återbetalas`; }); done(path(cid), m); }
