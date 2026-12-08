'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { kr } from '@/lib/format';
import { collect, createOrder, notify, sellUnclaimed } from '@/lib/services/repair';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const actor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));
const path = (cid: number) => `/c/${cid}/reparation`;
export async function orderAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Ordern är sparad som nummer ${await createOrder(a, form(fd))}`; }); done(path(cid), m); }
export async function collectAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const r = await collect(a, id, form(fd)); m = `Uthämtningen är bokförd – ${kr(r.total)} kr varav moms ${kr(r.vat)} kr`; }); done(path(cid), m); }
export async function notifyAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Underrättelsen är registrerad – saken får säljas från ${await notify(a, id, form(fd))}`; }); done(path(cid), m); }
export async function sellAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const r = await sellUnclaimed(a, id, form(fd)); m = `Försäljningen är bokförd – ${kr(r.kept)} kr täcker reparationen${r.surplus ? `, överskott ${kr(r.surplus)} kr till kunden` : ''}${r.loss ? `, förlust ${kr(r.loss)} kr` : ''}`; }); done(path(cid), m); }
