'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { kr } from '@/lib/format';
import { addAssignment, addLicence, addSale, deliver, recognizeLicence } from '@/lib/services/photographer';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const actor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));
const path = (cid: number) => `/c/${cid}/fotograf`;
export async function assignmentAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const v = await addAssignment(a, form(fd)); m = v ? `Uppdraget är bokat – handpenningen är bokförd med moms ${kr(v)} kr` : 'Uppdraget är bokat'; }); done(path(cid), m); }
export async function deliverAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Uppdraget är levererat och fakturerat – ${kr(await deliver(a, id, form(fd)))} kr kvar att betala`; }); done(path(cid), m); }
export async function licenceAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Licensen är fakturerad – moms ${kr(await addLicence(a, form(fd)))} kr`; }); done(path(cid), m); }
export async function recognizeAction(cid: number, id: number) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `${kr(await recognizeLicence(a, id))} kr licensintäkt är intäktsförd`; }); done(path(cid), m); }
export async function saleAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Försäljningen är bokförd – moms ${kr(await addSale(a, form(fd)))} kr`; }); done(path(cid), m); }
