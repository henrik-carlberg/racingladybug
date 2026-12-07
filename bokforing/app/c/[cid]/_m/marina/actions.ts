'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { kr } from '@/lib/format';
import { addBerth, invoice, joinQueue, markPaid, periodize, queueFee, returnDeposit } from '@/lib/services/marina';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const actor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));
const path = (cid: number) => `/c/${cid}/marina`;
export async function berthAction(cid: number, fd: FormData) { const a = await actor(cid); await attempt(path(cid), () => addBerth(a, form(fd))); done(path(cid), 'Platsen är tillagd'); }
export async function invoiceAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const r = await invoice(a, id, form(fd)); m = `Säsongsfakturan ${kr(r.total)} kr är bokförd – moms ${kr(r.vat)} kr, avgiften intäktsförs under säsongen`; }); done(path(cid), m); }
export async function paidAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Inbetalningen ${kr(await markPaid(a, id, form(fd)))} kr är bokförd`; }); done(path(cid), m); }
export async function periodizeAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `${kr(await periodize(a, id, form(fd)))} kr är intäktsfört`; }); done(path(cid), m); }
export async function depositAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Depositionen ${kr(await returnDeposit(a, id, form(fd)))} kr är återbetald`; }); done(path(cid), m); }
export async function queueAction(cid: number, fd: FormData) { const a = await actor(cid); await attempt(path(cid), () => joinQueue(a, form(fd))); done(path(cid), 'Ställd i kö'); }
export async function feeAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Köavgiften är bokförd – moms ${kr(await queueFee(a, id, form(fd)))} kr`; }); done(path(cid), m); }
