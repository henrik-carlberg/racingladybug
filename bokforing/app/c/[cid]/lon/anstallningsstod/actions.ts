'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { addSupport, claim, markPaid } from '@/lib/services/employment-support';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const path = (cid: number) => `/c/${cid}/lon/anstallningsstod`;
export async function supportAction(cid: number, fd: FormData) { const a = userActor(await requireCompany(cid, { perm: 'payroll' })); await attempt(path(cid), () => addSupport(a, form(fd))); done(path(cid), 'Beslutet är registrerat'); }
export async function claimAction(cid: number, sid: number, month: string) { const a = userActor(await requireCompany(cid, { perm: 'payroll' })); await attempt(path(cid), () => claim(a, sid, month)); done(path(cid), `Stödet för ${month} är rekvirerat och bokfört`); }
export async function paidAction(cid: number, claimId: number, fd: FormData) { const a = userActor(await requireCompany(cid, { perm: 'payroll' })); await attempt(path(cid), () => markPaid(a, claimId, form(fd))); done(path(cid), 'Utbetalningen är bokförd'); }
