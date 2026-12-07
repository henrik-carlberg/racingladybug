'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { kr } from '@/lib/format';
import { addExtra, addHorse, bookFeed, checkout, createTerm, enroll, enrollmentPaid, invoiceLivery, liveryPaid, recognizeTerm } from '@/lib/services/riding';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const actor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));
const path = (cid: number) => `/c/${cid}/ridskola`;
export async function termAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Terminen ${await createTerm(a, form(fd))} är skapad`; }); done(path(cid), m); }
export async function enrollAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Terminsavgiften är fakturerad – moms ${kr(await enroll(a, id, form(fd)))} kr`; }); done(path(cid), m); }
export async function enrollPaidAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Terminsavgiften ${kr(await enrollmentPaid(a, id, form(fd)))} kr är betald`; }); done(path(cid), m); }
export async function recognizeAction(cid: number, id: number) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `${kr(await recognizeTerm(a, id))} kr terminsavgifter är intäktsförda`; }); done(path(cid), m); }
export async function horseAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `${await addHorse(a, form(fd))} är inackorderad`; }); done(path(cid), m); }
export async function extraAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Tillägget ${kr(await addExtra(a, id, form(fd)))} kr är registrerat`; }); done(path(cid), m); }
export async function liveryAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Inackorderingen är fakturerad – ${kr(await invoiceLivery(a, id, form(fd)))} kr`; }); done(path(cid), m); }
export async function liveryPaidAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Inackorderingen ${kr(await liveryPaid(a, id, form(fd)))} kr är betald`; }); done(path(cid), m); }
export async function checkoutAction(cid: number, id: number) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { await checkout(a, id); m = 'Hästen är utskriven ur stallet'; }); done(path(cid), m); }
export async function feedAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Fodret ${kr(await bookFeed(a, form(fd)))} kr är bokfört`; }); done(path(cid), m); }
