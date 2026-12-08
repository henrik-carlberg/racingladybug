'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { kr } from '@/lib/format';
import { addOrder, deliver, invoiceMonth, releaseExpired, remake } from '@/lib/services/dental-lab';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const actor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));
const path = (cid: number) => `/c/${cid}/tandtekniker`;
export async function orderAction(cid: number, fd: FormData) { const a = await actor(cid); await attempt(path(cid), async () => { await addOrder(a, form(fd)); }); done(path(cid), 'Beställningen är registrerad'); }
export async function deliverAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Arbetet är levererat – garantiavsättning ${kr(await deliver(a, id, form(fd)))} kr`; }); done(path(cid), m); }
export async function remakeAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const r = await remake(a, id, form(fd)); m = `Omgörningen är registrerad – ${kr(r.use)} kr ur garantiavsättningen${r.over ? `, ${kr(r.over)} kr utöver avsättningen` : ''}`; }); done(path(cid), m); }
export async function monthAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const r = await invoiceMonth(a, form(fd)); m = `${r.n} kliniker är fakturerade – ${kr(r.total)} kr momsfritt`; }); done(path(cid), m); }
export async function releaseAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `${kr(await releaseExpired(a, form(fd)))} kr garantiavsättning är upplöst`; }); done(path(cid), m); }
