'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { kr } from '@/lib/format';
import { addDay, addParty, recognizeMonth, sellCard } from '@/lib/services/amusement';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const actor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));
const path = (cid: number) => `/c/${cid}/noje`;
export async function dayAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Dagskassan på ${kr(await addDay(a, form(fd)))} kr är bokförd`; }); done(path(cid), m); }
export async function partyAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const r = await addParty(a, form(fd)); m = `Kalaset på ${kr(r.gross)} kr är bokfört – entré ${kr(r.admission)}, mat ${kr(r.food)}, kalaspåse ${kr(r.merch)} kr`; }); done(path(cid), m); }
export async function cardAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Årskortet är sålt – ${kr(await sellCard(a, form(fd)))} kr exkl. moms intäktsförs över tolv månader`; }); done(path(cid), m); }
export async function recognizeAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const r = await recognizeMonth(a, form(fd)); m = `${kr(r.sum)} kr är intäktsfört för ${r.count} årskort`; }); done(path(cid), m); }
