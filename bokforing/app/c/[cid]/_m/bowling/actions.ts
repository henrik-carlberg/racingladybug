'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { kr } from '@/lib/format';
import { league, party, recognize, visit } from '@/lib/services/bowling';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const actor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));
const path = (cid: number) => `/c/${cid}/bowling`;
export async function visitAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Bokningen är bokförd – moms ${kr(await visit(a, form(fd)))} kr`; }); done(path(cid), m); }
export async function partyAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Kalaset är bokfört – moms ${kr(await party(a, form(fd)))} kr`; }); done(path(cid), m); }
export async function leagueAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Serien är fakturerad – ${kr(await league(a, form(fd)))} kr`; }); done(path(cid), m); }
export async function recognizeAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `${kr(await recognize(a, form(fd)))} kr är intäktsfört`; }); done(path(cid), m); }
