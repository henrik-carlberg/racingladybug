'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { kr } from '@/lib/format';
import { addCabin, bookStay, settleDeposit } from '@/lib/services/cabin';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const actor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));
const path = (cid: number) => `/c/${cid}/stuguthyrning`;
export async function cabinAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Stugan ${await addCabin(a, form(fd))} är tillagd`; }); done(path(cid), m); }
export async function stayAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const r = await bookStay(a, form(fd)); m = `Vistelsen är bokförd – moms 12 % ${kr(r.vat)} kr${r.rc ? `, omvänd moms på provisionen ${kr(r.rc)} kr` : ''}${r.inVat ? `, ingående moms på provisionen ${kr(r.inVat)} kr` : ''}, insättning ${kr(r.payout)} kr`; }); done(path(cid), m); }
export async function settleAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const r = await settleDeposit(a, id, form(fd)); m = `Depositionen är reglerad – ${kr(r.refund)} kr återbetalt${r.damage ? `, skadeersättning ${kr(r.damage)} kr` : ''}`; }); done(path(cid), m); }
