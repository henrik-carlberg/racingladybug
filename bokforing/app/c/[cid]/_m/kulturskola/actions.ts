'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { kr } from '@/lib/format';
import { addTerm, enroll, pay, recognize, tickets } from '@/lib/services/arts-school';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const actor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));
const path = (cid: number) => `/c/${cid}/kulturskola`;
export async function termAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Terminen ${await addTerm(a, form(fd))} är tillagd`; }); done(path(cid), m); }
export async function enrollAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const r = await enroll(a, id, form(fd)); m = `${r.student} är anmäld – avgift ${kr(r.fee)} kr${r.sibling ? ' med syskonrabatt' : ''}`; }); done(path(cid), m); }
export async function payAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const r = await pay(a, id, form(fd)); m = `Avgiften är bokförd – ${kr(r.net)} kr exkl. moms ${r.direct ? 'som intäkt' : 'som förutbetald intäkt'}`; }); done(path(cid), m); }
export async function recognizeAction(cid: number, id: number) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const r = await recognize(a, id); m = `${r.month}: ${kr(r.amount)} kr är intäktsfört`; }); done(path(cid), m); }
export async function ticketAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Biljettintäkten är bokförd – moms 6 % ${kr(await tickets(a, form(fd)))} kr`; }); done(path(cid), m); }
