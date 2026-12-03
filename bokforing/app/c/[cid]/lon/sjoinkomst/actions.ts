'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { kr } from '@/lib/format';
import { addPeriod, addVessel, markApplied, markPaid, saveSupport } from '@/lib/services/seafarers';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const path = (cid: number) => `/c/${cid}/lon/sjoinkomst`;
const actor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'payroll' }));
const booker = async (cid: number) => { const s = await requireCompany(cid, { perm: 'payroll' }); await requireCompany(cid, { perm: 'ledger' }); return userActor(s); };
export async function vesselAction(cid: number, fd: FormData) { const a = await actor(cid); await attempt(path(cid), () => addVessel(a, form(fd))); done(path(cid), 'Fartyget är tillagt'); }
export async function periodAction(cid: number, fd: FormData) { const a = await actor(cid); await attempt(path(cid), () => addPeriod(a, form(fd))); done(path(cid), 'Perioden ombord är registrerad'); }
export async function supportAction(cid: number, vesselId: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Sjöfartsstöd ${kr(await saveSupport(a, vesselId, form(fd)))} kr är sparat`; }); done(path(cid), m); }
export async function appliedAction(cid: number, vesselId: number, period: string, fd: FormData) { const a = await actor(cid); await attempt(path(cid), () => markApplied(a, vesselId, period, form(fd))); done(path(cid), 'Stödet är markerat som sökt'); }
export async function paidAction(cid: number, vesselId: number, period: string, fd: FormData) { const a = await booker(cid); let m = ''; await attempt(path(cid), async () => { m = `Sjöfartsstöd ${kr(await markPaid(a, vesselId, period, form(fd)))} kr är bokfört`; }); done(path(cid), m); }
