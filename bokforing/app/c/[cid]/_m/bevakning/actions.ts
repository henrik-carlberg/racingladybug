'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { kr } from '@/lib/format';
import { addSubscription, invoiceAssignment, invoiceMonth, saveGuard, toggleSubscription } from '@/lib/services/security-guard';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const actor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));
const path = (cid: number) => `/c/${cid}/bevakning`;
export async function guardAction(cid: number, fd: FormData) { const a = await actor(cid); await attempt(path(cid), async () => { await saveGuard(a, form(fd)); }); done(path(cid), 'Väktaren är sparad'); }
export async function assignmentAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const r = await invoiceAssignment(a, form(fd)); m = `Uppdraget är fakturerat – ${kr(r.gross)} kr`; }); done(path(cid), m); }
export async function subAction(cid: number, fd: FormData) { const a = await actor(cid); await attempt(path(cid), async () => { await addSubscription(a, form(fd)); }); done(path(cid), 'Abonnemanget är sparat'); }
export async function monthAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const r = await invoiceMonth(a, form(fd)); m = `${r.n} abonnemang är fakturerade – ${kr(r.total)} kr`; }); done(path(cid), m); }
export async function toggleAction(cid: number, id: number) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = (await toggleSubscription(a, id)) ? 'Abonnemanget är aktivt' : 'Abonnemanget är pausat'; }); done(path(cid), m); }
