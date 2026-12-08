'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { kr } from '@/lib/format';
import { buyLot, roast, sell } from '@/lib/services/coffee';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const actor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));
const path = (cid: number) => `/c/${cid}/kafferosteri`;
export async function lotAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const r = await buyLot(a, form(fd)); m = `Råkaffet är bokfört – moms ${kr(r.vat)} kr`; }); done(path(cid), m); }
export async function roastAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Rostningen är registrerad – svinn ${String(await roast(a, form(fd))).replace('.', ',')} %`; }); done(path(cid), m); }
export async function saleAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const r = await sell(a, form(fd)); m = `Försäljningen är fakturerad – ${kr(r.gross)} kr`; }); done(path(cid), m); }
