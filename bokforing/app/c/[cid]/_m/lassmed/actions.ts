'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { kr } from '@/lib/format';
import { addSystem, createJob, invoice, issueKey } from '@/lib/services/locksmith';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const actor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));
const path = (cid: number) => `/c/${cid}/lassmed`;
export async function jobAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const r = await createJob(a, form(fd)); m = `Arbetet är registrerat – arbetskostnad ${kr(r.labour)} kr exkl. moms`; }); done(path(cid), m); }
export async function invoiceAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const r = await invoice(a, id, form(fd)); m = `Arbetet är fakturerat – ${kr(r.gross)} kr${r.rot ? `, ROT-avdrag ${kr(r.rot)} kr` : ''}`; }); done(path(cid), m); }
export async function systemAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Låssystemet ${await addSystem(a, form(fd))} är tillagt`; }); done(path(cid), m); }
export async function keyAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const r = await issueKey(a, id, form(fd)); m = `Nyckel ${r.n} i ${r.name} är utlämnad`; }); done(path(cid), m); }
