'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { kr } from '@/lib/format';
import { addCallout, addContract, addJob, contractPaid, recognizeMonth } from '@/lib/services/garden';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const actor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));
const path = (cid: number) => `/c/${cid}/tradgard`;
export async function jobAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const r = await addJob(a, form(fd)); m = `Trädgårdsarbetet är fakturerat – ${kr(r.gross)} kr${r.rut ? `, varav RUT ${kr(r.rut)} kr` : ''}`; }); done(path(cid), m); }
export async function contractAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Snöröjningsavtalet är fakturerat – ${kr(await addContract(a, form(fd)))} kr exkl. moms bokas som förutbetald intäkt`; }); done(path(cid), m); }
export async function paidAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Betalningen på ${kr(await contractPaid(a, id, form(fd)))} kr är bokförd`; }); done(path(cid), m); }
export async function recognizeAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const r = await recognizeMonth(a, form(fd)); m = `Snöröjning ${r.month} är intäktsförd med ${kr(r.amount)} kr`; }); done(path(cid), m); }
export async function calloutAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Utryckningen på ${kr(await addCallout(a, id, form(fd)))} kr är fakturerad`; }); done(path(cid), m); }
