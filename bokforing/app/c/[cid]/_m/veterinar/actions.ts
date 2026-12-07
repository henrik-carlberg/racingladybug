'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { kr } from '@/lib/format';
import { addPatient, addVisit, deny, markPaid } from '@/lib/services/veterinary';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const actor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));
const path = (cid: number) => `/c/${cid}/veterinar`;
export async function patientAction(cid: number, fd: FormData) { const a = await actor(cid); await attempt(path(cid), () => addPatient(a, form(fd))); done(path(cid), 'Patienten är tillagd'); }
export async function visitAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const r = await addVisit(a, id, form(fd)); m = `Besöket är bokfört – ${kr(r.total)} kr, djurägaren ${kr(r.owner)} kr, försäkringsbolaget ${kr(r.insurer)} kr`; }); done(path(cid), m); }
export async function paidAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Inbetalningen ${kr(await markPaid(a, id, form(fd)))} kr är bokförd`; }); done(path(cid), m); }
export async function denyAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `${kr(await deny(a, id, form(fd)))} kr är flyttat till djurägaren`; }); done(path(cid), m); }
