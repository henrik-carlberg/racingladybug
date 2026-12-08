'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { kr } from '@/lib/format';
import { addCost, bottle, declare, gauge, sell, start } from '@/lib/services/distillery';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const actor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));
const path = (cid: number) => `/c/${cid}/destilleri`;
const lit = (n: number) => String(n).replace('.', ',');
export async function startAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Tillverkningen ${await start(a, form(fd))} är startad`; }); done(path(cid), m); }
export async function costAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Kostnaden är bokförd på tillverkningen – ${kr(await addCost(a, id, form(fd)))} kr exkl. moms`; }); done(path(cid), m); }
export async function gaugeAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const r = await gauge(a, id, form(fd)); m = `Mätningen är sparad – ${lit(r.pure)} liter ren alkohol${r.loss ? `, ${lit(r.loss)} % avdunstat` : ''}`; }); done(path(cid), m); }
export async function bottleAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Tillverkningen är buteljerad – ${lit(await bottle(a, id, form(fd)))} liter ren alkohol`; }); done(path(cid), m); }
export async function sellAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const r = await sell(a, form(fd)); m = `Försäljningen är bokförd – ${lit(r.pure)} liter ren alkohol${r.vat ? `, moms ${kr(r.vat)} kr` : ' utan moms'}`; }); done(path(cid), m); }
export async function declareAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const r = await declare(a, form(fd)); m = `Alkoholskatten för ${r.month} är bokförd – ${kr(r.tax)} kr`; }); done(path(cid), m); }
