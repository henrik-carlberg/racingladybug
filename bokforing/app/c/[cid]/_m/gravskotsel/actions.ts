'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { kr } from '@/lib/format';
import { addContract, addPlanting, pay, recognize } from '@/lib/services/grave-care';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const actor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));
const path = (cid: number) => `/c/${cid}/gravskotsel`;
export async function contractAction(cid: number, fd: FormData) { const a = await actor(cid); await attempt(path(cid), async () => { await addContract(a, form(fd)); }); done(path(cid), 'Avtalet är sparat'); }
export async function payAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Betalningen på ${kr(await pay(a, id, form(fd)))} kr är bokförd som förutbetald intäkt`; }); done(path(cid), m); }
export async function recognizeAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const r = await recognize(a, form(fd)); m = `${r.n} avtalsmånader är intäktsförda – ${kr(r.total)} kr`; }); done(path(cid), m); }
export async function plantingAction(cid: number, fd: FormData) { const a = await actor(cid); await attempt(path(cid), async () => { await addPlanting(a, form(fd)); }); done(path(cid), 'Planteringen är fakturerad'); }
