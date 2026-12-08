'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { kr } from '@/lib/format';
import { addBatch, buyMilk, decide, sell } from '@/lib/services/dairy';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const actor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));
const path = (cid: number) => `/c/${cid}/gardsmejeri`;
export async function milkAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Mjölkinköpet är bokfört – moms ${kr(await buyMilk(a, form(fd)))} kr`; }); done(path(cid), m); }
export async function batchAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Batchen ligger i lager – färdiglagrad ${await addBatch(a, form(fd))}`; }); done(path(cid), m); }
export async function decideAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const r = await decide(a, id, form(fd)); m = r.approve ? 'Batchen är godkänd för försäljning' : `Batchen är kasserad – ${kr(r.off)} kr nedskrivet`; }); done(path(cid), m); }
export async function saleAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const r = await sell(a, id, form(fd)); m = `Försäljningen är fakturerad – ${kr(r.gross)} kr`; }); done(path(cid), m); }
