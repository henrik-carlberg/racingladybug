'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { kr } from '@/lib/format';
import { addPump, day, read, sellCard, settle, useWash } from '@/lib/services/fuel';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const actor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));
const path = (cid: number) => `/c/${cid}/bensinstation`;
const lit = (n: number) => String(n).replace('.', ',');
export async function dayAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Dagskassan är bokförd – moms ${kr(await day(a, form(fd)))} kr`; }); done(path(cid), m); }
export async function settleAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Avräkningen med oljebolaget är bokförd – ${kr(await settle(a, form(fd)))} kr utbetalt`; }); done(path(cid), m); }
export async function cardAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Tvättkortet är bokfört – moms ${kr(await sellCard(a, form(fd)))} kr`; }); done(path(cid), m); }
export async function washAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Tvätten är intäktsförd – ${await useWash(a, id, form(fd))} tvättar kvar`; }); done(path(cid), m); }
export async function pumpAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Pumpen ${await addPump(a, form(fd))} är tillagd`; }); done(path(cid), m); }
export async function readAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Avläsningen är sparad – ${lit(await read(a, id, form(fd)))} liter sedan förra`; }); done(path(cid), m); }
