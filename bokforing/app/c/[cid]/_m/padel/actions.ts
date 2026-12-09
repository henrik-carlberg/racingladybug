'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { kr } from '@/lib/format';
import { addCourt, book, day, member, recognize, sellCard } from '@/lib/services/padel';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const actor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));
const path = (cid: number) => `/c/${cid}/padel`;
export async function courtAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Banan ${await addCourt(a, form(fd))} är tillagd`; }); done(path(cid), m); }
export async function bookAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const g = await book(a, form(fd)); m = g < 0 ? 'Bokningen är registrerad med klippkort' : `Bokningen är registrerad – ${kr(g)} kr`; }); done(path(cid), m); }
export async function dayAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Dagskassan är bokförd – moms ${kr(await day(a, form(fd)))} kr`; }); done(path(cid), m); }
export async function memberAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Medlemskapet är bokfört – moms ${kr(await member(a, form(fd)))} kr`; }); done(path(cid), m); }
export async function recognizeAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Medlemsavgifterna är intäktsförda – ${kr(await recognize(a, form(fd)))} kr`; }); done(path(cid), m); }
export async function cardAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Klippkortet är sålt – moms ${kr(await sellCard(a, form(fd)))} kr`; }); done(path(cid), m); }
