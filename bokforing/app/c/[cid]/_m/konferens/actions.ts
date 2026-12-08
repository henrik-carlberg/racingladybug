'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { kr } from '@/lib/format';
import { createBooking, finalCount, invoice, payDeposit } from '@/lib/services/conference';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const actor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));
const path = (cid: number) => `/c/${cid}/konferens`;
export async function bookAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Konferensbokningen är sparad som nummer ${await createBooking(a, form(fd))}`; }); done(path(cid), m); }
export async function depositAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const r = await payDeposit(a, id, form(fd)); m = `Handpenningen är bokförd – moms 12 % ${kr(r.vat12)} kr och 25 % ${kr(r.vat25)} kr`; }); done(path(cid), m); }
export async function countAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const f = await finalCount(a, id, form(fd)); m = f ? `Slutligt antal är sparat – avbokningsavgift ${kr(f)} kr för rum som släpptes efter släppdatumet` : 'Slutligt antal är sparat'; }); done(path(cid), m); }
export async function invoiceAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const r = await invoice(a, id, form(fd)); m = `Konferensen är fakturerad – totalt ${kr(r.total)} kr, att betala ${kr(r.due)} kr efter handpenning`; }); done(path(cid), m); }
