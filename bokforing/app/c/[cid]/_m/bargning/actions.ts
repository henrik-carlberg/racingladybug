'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { kr } from '@/lib/format';
import { addJob, insurerPaid, release } from '@/lib/services/towing';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const actor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));
const path = (cid: number) => `/c/${cid}/bargning`;
export async function jobAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const r = await addJob(a, form(fd)); m = `Bärgningen är fakturerad – ${kr(r.gross)} kr, ägaren betalar ${kr(r.customer)} kr${r.insurer ? `, bolaget ${kr(r.insurer)} kr` : ''}`; }); done(path(cid), m); }
export async function paidAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Bolagets betalning på ${kr(await insurerPaid(a, id, form(fd)))} kr är bokförd`; }); done(path(cid), m); }
export async function releaseAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const r = await release(a, id, form(fd)); m = `Fordonet är uthämtat – ${r.days} dygn, ${kr(r.gross)} kr`; }); done(path(cid), m); }
