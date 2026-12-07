'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { kr } from '@/lib/format';
import { addDelivery, addOrder, bookDay, invoiceCustomer, noShow, pickupOrder, setReturn } from '@/lib/services/bakery';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const actor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));
const path = (cid: number) => `/c/${cid}/bageri`;
export async function dayAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Dagskassan är bokförd – moms ${kr(await bookDay(a, form(fd)))} kr`; }); done(path(cid), m); }
export async function deliveryAction(cid: number, fd: FormData) { const a = await actor(cid); await attempt(path(cid), () => addDelivery(a, form(fd))); done(path(cid), 'Leveransen är registrerad'); }
export async function returnAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); await attempt(path(cid), () => setReturn(a, id, form(fd))); done(path(cid), 'Returen är registrerad'); }
export async function invoiceAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Grossistfakturan är bokförd – ${kr(await invoiceCustomer(a, form(fd)))} kr inkl. moms`; }); done(path(cid), m); }
export async function orderAction(cid: number, fd: FormData) { const a = await actor(cid); await attempt(path(cid), () => addOrder(a, form(fd))); done(path(cid), 'Beställningen är registrerad'); }
export async function pickupAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Beställningen är hämtad – ${kr(await pickupOrder(a, id, form(fd)))} kr betalt vid hämtning`; }); done(path(cid), m); }
export async function noShowAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Beställningen är avslutad som ej hämtad – ${kr(await noShow(a, id, form(fd)))} kr intäktsfört`; }); done(path(cid), m); }
