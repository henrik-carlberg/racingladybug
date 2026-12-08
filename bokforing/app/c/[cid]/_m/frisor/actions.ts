'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { kr } from '@/lib/format';
import { addChair, checkFTax, count, day, invoiceChair, noShow, purchase, tipsToPayroll } from '@/lib/services/salon';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const actor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));
const path = (cid: number) => `/c/${cid}/frisor`;
export async function dayAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Dagskassan är bokförd – moms ${kr(await day(a, form(fd)))} kr`; }); done(path(cid), m); }
export async function tipsAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `${kr(await tipsToPayroll(a, form(fd)))} kr dricks är flyttad till lönen`; }); done(path(cid), m); }
export async function noShowAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Avgiften för uteblivet besök är bokförd – ${kr(await noShow(a, form(fd)))} kr utan moms`; }); done(path(cid), m); }
export async function purchaseAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Inköpet är bokfört – moms ${kr(await purchase(a, form(fd)))} kr`; }); done(path(cid), m); }
export async function countAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const d = await count(a, form(fd)); m = `Inventeringen är bokförd – lagret har ${d >= 0 ? 'ökat' : 'minskat'} med ${kr(Math.abs(d))} kr`; }); done(path(cid), m); }
export async function chairAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `${await addChair(a, form(fd))} är tillagd som stolhyresgäst`; }); done(path(cid), m); }
export async function fTaxAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `F-skatten för ${await checkFTax(a, id)} är kontrollerad`; }); done(path(cid), m); }
export async function invoiceAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Stolhyran är fakturerad – ${kr(await invoiceChair(a, id, form(fd)))} kr`; }); done(path(cid), m); }
