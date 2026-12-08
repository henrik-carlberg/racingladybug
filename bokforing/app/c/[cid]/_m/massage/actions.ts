'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { kr } from '@/lib/format';
import { expire, sellCard, settle, treat, useClip } from '@/lib/services/massage';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const actor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));
const path = (cid: number) => `/c/${cid}/massage`;
export async function treatAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Behandlingen är bokförd – moms ${kr(await treat(a, form(fd)))} kr`; }); done(path(cid), m); }
export async function cardAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Klippkortet är bokfört – moms ${kr(await sellCard(a, form(fd)))} kr`; }); done(path(cid), m); }
export async function clipAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Klippet är intäktsfört – ${await useClip(a, id, form(fd))} klipp kvar`; }); done(path(cid), m); }
export async function expireAction(cid: number, id: number) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Klippkortet har gått ut – ${kr(await expire(a, id))} kr är intäktsfört`; }); done(path(cid), m); }
export async function settleAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Avräkningen är bokförd – ${kr(await settle(a, form(fd)))} kr utbetalt`; }); done(path(cid), m); }
