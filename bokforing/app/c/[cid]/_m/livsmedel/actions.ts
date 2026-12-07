'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { kr } from '@/lib/format';
import { bookDay, settle } from '@/lib/services/grocery';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const actor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));
const path = (cid: number) => `/c/${cid}/livsmedel`;
export async function dayAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const r = await bookDay(a, form(fd)); m = `Dagskassan är bokförd – kassa ${kr(r.cash)} kr, moms ${kr(r.vat)} kr`; }); done(path(cid), m); }
export async function settleAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const p = await settle(a, form(fd)); m = p >= 0 ? `Avräkningen är bokförd – ${kr(p)} kr att betala` : `Avräkningen är bokförd – ${kr(-p)} kr att få`; }); done(path(cid), m); }
