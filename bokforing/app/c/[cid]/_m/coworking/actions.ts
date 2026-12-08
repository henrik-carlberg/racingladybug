'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { kr } from '@/lib/format';
import { addMember, endMember, invoiceMonth, meeting, sharedCost } from '@/lib/services/coworking';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const actor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));
const path = (cid: number) => `/c/${cid}/coworking`;
export async function memberAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const r = await addMember(a, form(fd)); m = `${r.name} är tillagd${r.voluntary ? ' med frivillig skattskyldighet' : r.exempt ? ' – hyran är momsfri' : ''}`; }); done(path(cid), m); }
export async function endAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); await attempt(path(cid), async () => { await endMember(a, id, form(fd)); }); done(path(cid), 'Medlemskapet är avslutat'); }
export async function monthAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const r = await invoiceMonth(a, form(fd)); m = r.n ? `${r.n} fakturor är bokförda – ${kr(r.net)} kr exkl. moms, moms ${kr(r.vat)} kr` : 'Alla medlemmar är redan fakturerade för månaden'; }); done(path(cid), m); }
export async function meetingAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const r = await meeting(a, form(fd)); m = `Mötesrummet är fakturerat – ${kr(r.net)} kr exkl. moms`; }); done(path(cid), m); }
export async function costAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const r = await sharedCost(a, form(fd)); m = `Kostnaden är bokförd – avdragsgill moms ${kr(r.deductible)} kr (${String(r.share).replace('.', ',')} %)`; }); done(path(cid), m); }
