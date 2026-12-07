'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { kr } from '@/lib/format';
import { addRental, forfeit, invoiceRental, pickup, ready, receive } from '@/lib/services/laundry';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const actor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));
const path = (cid: number) => `/c/${cid}/tvatteri`;
export async function receiveAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const v = await receive(a, form(fd)); m = v ? `Ordern är inlämnad och betald – moms ${kr(v)} kr` : 'Ordern är inlämnad'; }); done(path(cid), m); }
export async function readyAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); await attempt(path(cid), () => ready(a, id, form(fd))); done(path(cid), 'Ordern är klar för uthämtning'); }
export async function pickupAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const g = await pickup(a, id, form(fd)); m = g ? `Ordern är uthämtad och betald – ${kr(g)} kr` : 'Ordern är uthämtad – förskottet är intäktsfört'; }); done(path(cid), m); }
export async function forfeitAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Ordern är avslutad som ej uthämtad – ${kr(await forfeit(a, id, form(fd)))} kr intäktsfört`; }); done(path(cid), m); }
export async function rentalAction(cid: number, fd: FormData) { const a = await actor(cid); await attempt(path(cid), () => addRental(a, form(fd))); done(path(cid), 'Hyresavtalet är tillagt'); }
export async function rentalInvoiceAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Hyrtextilen är fakturerad – ${kr(await invoiceRental(a, id, form(fd)))} kr inkl. moms`; }); done(path(cid), m); }
