'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { kr } from '@/lib/format';
import { addCost, addLoss, createEvent, depositPaid, invoiceEvent } from '@/lib/services/catering';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const actor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));
const path = (cid: number) => `/c/${cid}/catering`;
export async function eventAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Beställningen är registrerad – ${kr(await createEvent(a, form(fd)))} kr inkl. moms`; }); done(path(cid), m); }
export async function depositAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Handpenningen ${kr(await depositPaid(a, id, form(fd)))} kr är bokförd`; }); done(path(cid), m); }
export async function costAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Råvarorna är bokförda – råvarukostnad ${String(await addCost(a, id, form(fd))).replace('.', ',')} %`; }); done(path(cid), m); }
export async function invoiceAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Slutfakturan är bokförd – att betala ${kr(await invoiceEvent(a, id, form(fd)))} kr`; }); done(path(cid), m); }
export async function lossAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Ersättningen ${kr(await addLoss(a, id, form(fd)))} kr för förlorad utrustning är fakturerad`; }); done(path(cid), m); }
