'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { kr } from '@/lib/format';
import { addCost, deliver, presale, sale, start, support } from '@/lib/services/film';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const actor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));
const path = (cid: number) => `/c/${cid}/filmproduktion`;
export async function startAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Produktionen ${await start(a, form(fd))} är startad`; }); done(path(cid), m); }
export async function costAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const r = await addCost(a, id, form(fd)); m = `Kostnaden är bokförd – ${kr(r.net)} kr exkl. moms${r.over ? ' (budgeten är överskriden)' : ''}`; }); done(path(cid), m); }
export async function supportAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Produktionsstödet är bokfört – ${kr(await support(a, id, form(fd)))} kr`; }); done(path(cid), m); }
export async function presaleAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Förköpet är bokfört – moms ${kr(await presale(a, id, form(fd)))} kr`; }); done(path(cid), m); }
export async function deliverAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const r = await deliver(a, id, form(fd)); m = `Produktionen är levererad – resultat vid leverans ${kr(r)} kr`; }); done(path(cid), m); }
export async function saleAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const v = await sale(a, id, form(fd)); m = `Licensen är fakturerad${v ? ` – moms ${kr(v)} kr` : ' utan moms'}`; }); done(path(cid), m); }
