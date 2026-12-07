'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { kr } from '@/lib/format';
import { addUnit, book, cancel, pay, readPower, recognize } from '@/lib/services/camping';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const actor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));
const path = (cid: number) => `/c/${cid}/camping`;
export async function unitAction(cid: number, fd: FormData) { const a = await actor(cid); await attempt(path(cid), () => addUnit(a, form(fd))); done(path(cid), 'Platsen är tillagd'); }
export async function bookAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Bokningen är registrerad – ${kr(await book(a, id, form(fd)))} kr inkl. moms`; }); done(path(cid), m); }
export async function payAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Förskottet är bokfört – moms 12 % ${kr(await pay(a, id, form(fd)))} kr`; }); done(path(cid), m); }
export async function recognizeAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `${kr(await recognize(a, id, form(fd)))} kr logi är intäktsfört`; }); done(path(cid), m); }
export async function cancelAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Bokningen är avbokad – återbetalning ${kr(await cancel(a, id, form(fd)))} kr`; }); done(path(cid), m); }
export async function powerAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const r = await readPower(a, id, form(fd)); m = `El ${r.kwh} kWh är fakturerad – ${kr(r.total)} kr inkl. moms`; }); done(path(cid), m); }
