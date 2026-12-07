'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { kr } from '@/lib/format';
import { addCost, createBatch, declareTax, packageBatch, sell, settlePant } from '@/lib/services/brewery';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const actor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));
const path = (cid: number) => `/c/${cid}/bryggeri`;
export async function batchAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Batchen ${await createBatch(a, form(fd))} är skapad`; }); done(path(cid), m); }
export async function costAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Bryggkostnaden ${kr(await addCost(a, id, form(fd)))} kr är bokförd`; }); done(path(cid), m); }
export async function packageAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Batchen är tappad – svinn ${String(await packageBatch(a, id, form(fd))).replace('.', ',')} %`; }); done(path(cid), m); }
export async function saleAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Försäljningen är fakturerad – ${kr(await sell(a, id, form(fd)))} kr`; }); done(path(cid), m); }
export async function taxAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Alkoholskatten ${kr(await declareTax(a, form(fd)))} kr är bokförd`; }); done(path(cid), m); }
export async function pantAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Pantavräkningen ${kr(await settlePant(a, form(fd)))} kr är bokförd`; }); done(path(cid), m); }
