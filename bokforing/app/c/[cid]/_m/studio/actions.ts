'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { kr } from '@/lib/format';
import { addShow, publish, sellPackage, session, showCost, sponsor } from '@/lib/services/studio';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const actor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));
const path = (cid: number) => `/c/${cid}/studio`;
export async function packageAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Timpaketet är sålt – moms ${kr(await sellPackage(a, form(fd)))} kr`; }); done(path(cid), m); }
export async function sessionAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Studiotiden är bokförd – ${kr(await session(a, form(fd)))} kr exkl. moms`; }); done(path(cid), m); }
export async function showAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Podden ${await addShow(a, form(fd))} är tillagd`; }); done(path(cid), m); }
export async function sponsorAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Sponsringen är bokförd – moms ${kr(await sponsor(a, form(fd)))} kr`; }); done(path(cid), m); }
export async function publishAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Avsnittet är publicerat – ${kr(await publish(a, id, form(fd)))} kr är intäktsfört`; }); done(path(cid), m); }
export async function costAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Kostnaden är bokförd – ${kr(await showCost(a, id, form(fd)))} kr exkl. moms`; }); done(path(cid), m); }
