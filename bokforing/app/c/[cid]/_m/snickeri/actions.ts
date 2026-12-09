'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { kr } from '@/lib/format';
import { advance, deliver, issue, order, purchase, waste, work } from '@/lib/services/joinery';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const actor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));
const path = (cid: number) => `/c/${cid}/snickeri`;
export async function orderAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Ordern ${await order(a, form(fd))} är registrerad`; }); done(path(cid), m); }
export async function advanceAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Förskottet är bokfört – moms ${kr(await advance(a, id, form(fd)))} kr`; }); done(path(cid), m); }
export async function buyAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Inköpet är bokfört på lager – ${kr(await purchase(a, form(fd)))} kr exkl. moms`; }); done(path(cid), m); }
export async function issueAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Materialet är fört till ordern – ${kr(await issue(a, id, form(fd)))} kr`; }); done(path(cid), m); }
export async function workAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Arbetet är aktiverat på ordern – ${kr(await work(a, id, form(fd)))} kr`; }); done(path(cid), m); }
export async function wasteAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Svinnet är bokfört – ${kr(await waste(a, form(fd)))} kr`; }); done(path(cid), m); }
export async function deliverAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const r = await deliver(a, id, form(fd)); m = `Ordern är levererad – faktura ${kr(r.invoice)} kr, täckningsbidrag ${kr(r.margin)} kr`; }); done(path(cid), m); }
