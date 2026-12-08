'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { kr } from '@/lib/format';
import { addDay, addSnow, recognizeMonth, sellPass } from '@/lib/services/ski';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const actor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));
const path = (cid: number) => `/c/${cid}/skidanlaggning`;
export async function dayAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const r = await addDay(a, form(fd)); m = `Dagskassan är bokförd – moms 6 % ${kr(r.vat6)} kr och 25 % ${kr(r.vat25)} kr`; }); done(path(cid), m); }
export async function passAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Säsongskortet är sålt – ${kr(await sellPass(a, form(fd)))} kr exkl. moms bokas som förutbetald intäkt`; }); done(path(cid), m); }
export async function recognizeAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const r = await recognizeMonth(a, form(fd)); m = `Säsongskort ${r.month} är intäktsförda med ${kr(r.amount)} kr`; }); done(path(cid), m); }
export async function snowAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Snötillverkningen är bokförd – ${kr(await addSnow(a, form(fd)))} kr exkl. moms`; }); done(path(cid), m); }
