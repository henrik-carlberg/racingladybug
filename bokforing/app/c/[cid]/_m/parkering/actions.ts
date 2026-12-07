'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { kr } from '@/lib/format';
import { addArea, bookDay, bookRent, finePaid, issueFine, recognizePermit, sellPermit, writeOff } from '@/lib/services/parking-operator';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const actor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));
const path = (cid: number) => `/c/${cid}/parkering`;
export async function areaAction(cid: number, fd: FormData) { const a = await actor(cid); await attempt(path(cid), () => addArea(a, form(fd))); done(path(cid), 'Området är tillagt'); }
export async function dayAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Dagens P-avgifter är bokförda – moms ${kr(await bookDay(a, id, form(fd)))} kr`; }); done(path(cid), m); }
export async function permitAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Månadskortet är sålt – moms ${kr(await sellPermit(a, id, form(fd)))} kr, resten är förskott`; }); done(path(cid), m); }
export async function recognizeAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `${kr(await recognizePermit(a, id, form(fd)))} kr är intäktsfört`; }); done(path(cid), m); }
export async function fineAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); await attempt(path(cid), () => issueFine(a, id, form(fd))); done(path(cid), 'Kontrollavgiften är bokförd utan moms'); }
export async function finePaidAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Inbetalningen ${kr(await finePaid(a, id, form(fd)))} kr är bokförd`; }); done(path(cid), m); }
export async function writeOffAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `${kr(await writeOff(a, id, form(fd)))} kr är avskrivet`; }); done(path(cid), m); }
export async function rentAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Markhyran ${kr(await bookRent(a, id, form(fd)))} kr är bokförd`; }); done(path(cid), m); }
