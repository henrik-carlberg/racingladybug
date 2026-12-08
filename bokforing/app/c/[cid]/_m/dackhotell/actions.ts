'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { kr } from '@/lib/format';
import { bookChange, doChange, invoiceStorage, recognize, saveSet } from '@/lib/services/tyre-hotel';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const actor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));
const path = (cid: number) => `/c/${cid}/dackhotell`;
export async function setAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const r = await saveSet(a, form(fd)); m = `Däcksatsen för ${r.regno} är sparad${r.replace ? ' – däcken bör bytas' : ''}`; }); done(path(cid), m); }
export async function storageAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const r = await invoiceStorage(a, id, form(fd)); m = `Förvaringen är fakturerad – ${kr(r.gross)} kr som förutbetald intäkt`; }); done(path(cid), m); }
export async function recognizeAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const r = await recognize(a, form(fd)); m = `Förvaringsintäkt på ${kr(r.total)} kr är förd för ${r.n} förvaringar`; }); done(path(cid), m); }
export async function bookAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Skiftet för ${await bookChange(a, id, form(fd))} är bokat`; }); done(path(cid), m); }
export async function changeAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const r = await doChange(a, id, form(fd)); m = `Skiftet är fakturerat – ${kr(r.gross)} kr`; }); done(path(cid), m); }
