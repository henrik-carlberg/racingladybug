'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { kr } from '@/lib/format';
import { refund, sell, useLessons } from '@/lib/services/driving-school';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const actor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));
const path = (cid: number) => `/c/${cid}/trafikskola`;
export async function sellAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const r = await sell(a, form(fd)); m = `Paketet är sålt – moms ${kr(r.vat)} kr, resten är förskott tills lektionerna körs`; }); done(path(cid), m); }
export async function useAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const r = await useLessons(a, id, form(fd)); m = `${kr(r.amount)} kr är intäktsfört – ${r.left} lektioner kvar`; }); done(path(cid), m); }
export async function refundAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const r = await refund(a, id, form(fd)); m = `${kr(r.total)} kr är återbetalt, varav moms ${kr(r.vat)} kr`; }); done(path(cid), m); }
