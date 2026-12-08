'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { kr } from '@/lib/format';
import { insurerPaid, invoiceJob } from '@/lib/services/glazier';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const actor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));
const path = (cid: number) => `/c/${cid}/glasmasteri`;
export async function jobAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const r = await invoiceJob(a, form(fd)); m = `Glasarbetet är fakturerat – ${kr(r.gross)} kr, kunden betalar ${kr(r.customer)} kr${r.insurer ? `, försäkringsbolaget ${kr(r.insurer)} kr` : ''}${r.rot ? `, ROT-avdrag ${kr(r.rot)} kr` : ''}`; }); done(path(cid), m); }
export async function paidAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Försäkringsbolagets betalning på ${kr(await insurerPaid(a, id, form(fd)))} kr är bokförd`; }); done(path(cid), m); }
