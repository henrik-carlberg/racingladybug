'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { kr } from '@/lib/format';
import { addRoom, book, cancel, expire, pack, play, sellVoucher } from '@/lib/services/experience';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const actor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));
const path = (cid: number) => `/c/${cid}/upplevelser`;
export async function roomAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Rummet ${await addRoom(a, form(fd))} är tillagt`; }); done(path(cid), m); }
export async function bookAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const v = await book(a, form(fd)); m = `Bokningen är registrerad${v ? ` – moms ${kr(v)} kr` : ' med presentkort'}`; }); done(path(cid), m); }
export async function playAction(cid: number, id: number) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Passet är spelat – ${kr(await play(a, id))} kr är intäktsfört`; }); done(path(cid), m); }
export async function cancelAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const r = await cancel(a, id, form(fd)); m = r ? `Bokningen är avbokad – ${kr(r)} kr återbetalas` : 'Bokningen är avbokad'; }); done(path(cid), m); }
export async function voucherAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Presentkortet ${await sellVoucher(a, form(fd))} är sålt`; }); done(path(cid), m); }
export async function expireAction(cid: number, id: number) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Presentkortet har gått ut – ${kr(await expire(a, id))} kr är intäktsfört`; }); done(path(cid), m); }
export async function packAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Företagspaketet är fakturerat – moms ${kr(await pack(a, form(fd)))} kr`; }); done(path(cid), m); }
