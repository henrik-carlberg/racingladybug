'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { kr } from '@/lib/format';
import { addCost, bottle, declare, harvest, sell, startBatch } from '@/lib/services/winery';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const actor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));
const path = (cid: number) => `/c/${cid}/vingard`;
export async function harvestAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Skörden är registrerad – ${await harvest(a, form(fd))}`; }); done(path(cid), m); }
export async function batchAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `${await startBatch(a, form(fd))} är startad`; }); done(path(cid), m); }
export async function costAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Kostnaden är bokförd – ${kr(await addCost(a, id, form(fd)))} kr till pågående tillverkning`; }); done(path(cid), m); }
export async function bottleAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `${await bottle(a, id, form(fd))} är buteljerad`; }); done(path(cid), m); }
export async function sellAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Försäljningen är bokförd – moms ${kr(await sell(a, form(fd)))} kr`; }); done(path(cid), m); }
export async function declareAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const r = await declare(a, form(fd)); m = `Alkoholskatten för ${r.month} är bokförd – ${kr(r.tax)} kr`; }); done(path(cid), m); }
