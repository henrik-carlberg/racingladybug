'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { kr } from '@/lib/format';
import { addGame, addPayout, amortizeMonth, capitalize, release } from '@/lib/services/game-studio';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const actor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));
const path = (cid: number) => `/c/${cid}/spelstudio`;
export async function gameAction(cid: number, fd: FormData) { const a = await actor(cid); await attempt(path(cid), async () => { await addGame(a, form(fd)); }); done(path(cid), 'Spelprojektet är skapat'); }
export async function capitalizeAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const r = await capitalize(a, id, form(fd)); m = `${kr(r.amount)} kr är aktiverat som balanserad utgift${r.ab ? ' och lika mycket är fört till fond för utvecklingsutgifter' : ''}`; }); done(path(cid), m); }
export async function releaseAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `${await release(a, id, form(fd))} är släppt – avskrivningen börjar releasemånaden`; }); done(path(cid), m); }
export async function amortAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const r = await amortizeMonth(a, form(fd)); m = `Avskrivning på ${kr(r.sum)} kr är bokförd för ${r.count} spel`; }); done(path(cid), m); }
export async function payoutAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Utbetalningen är bokförd med ${kr(await addPayout(a, form(fd)))} kr`; }); done(path(cid), m); }
