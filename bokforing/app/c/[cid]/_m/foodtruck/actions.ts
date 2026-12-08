'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { kr } from '@/lib/format';
import { addPlace, count, day, purchase, settleFee, waste } from '@/lib/services/foodtruck';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const actor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));
const path = (cid: number) => `/c/${cid}/foodtruck`;
export async function placeAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `${await addPlace(a, form(fd))} är tillagd`; }); done(path(cid), m); }
export async function dayAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Dagskassan är bokförd – moms ${kr(await day(a, form(fd)))} kr`; }); done(path(cid), m); }
export async function feeAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Platsavgiften är bokförd – ${kr(await settleFee(a, id, form(fd)))} kr inkl. moms`; }); done(path(cid), m); }
export async function purchaseAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Inköpet är bokfört på lager – ${kr(await purchase(a, form(fd)))} kr exkl. moms`; }); done(path(cid), m); }
export async function wasteAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Svinnet är bokfört – ${kr(await waste(a, form(fd)))} kr`; }); done(path(cid), m); }
export async function countAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const u = await count(a, form(fd)); m = `Inventeringen är bokförd – förbrukning ${kr(u)} kr`; }); done(path(cid), m); }
