'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { kr } from '@/lib/format';
import { cancel, pause, recognize, sellMembership, sellPt, usePt } from '@/lib/services/gym';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const actor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));
const path = (cid: number) => `/c/${cid}/gym`;
export async function membershipAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Gymkortet är sålt – moms 6 % ${kr(await sellMembership(a, form(fd)))} kr, resten är förskott`; }); done(path(cid), m); }
export async function recognizeAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `${kr(await recognize(a, id, form(fd)))} kr är intäktsfört`; }); done(path(cid), m); }
export async function pauseAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Uppehållet är registrerat – kortet gäller nu till ${await pause(a, id, form(fd))}`; }); done(path(cid), m); }
export async function cancelAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Kortet är uppsagt – återbetalning ${kr(await cancel(a, id, form(fd)))} kr`; }); done(path(cid), m); }
export async function ptAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `PT-klippkortet är sålt – moms 25 % ${kr(await sellPt(a, form(fd)))} kr`; }); done(path(cid), m); }
export async function ptUseAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `${kr(await usePt(a, id, form(fd)))} kr är intäktsfört för passen`; }); done(path(cid), m); }
