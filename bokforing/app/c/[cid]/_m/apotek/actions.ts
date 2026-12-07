'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { kr } from '@/lib/format';
import { bookDay, settle } from '@/lib/services/pharmacy';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const actor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));
const path = (cid: number) => `/c/${cid}/apotek`;
export async function dayAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const r = await bookDay(a, form(fd)); m = `Dagskassan är bokförd – moms ${kr(r.vat)} kr, fordran på regionen ${kr(r.region)} kr`; }); done(path(cid), m); }
export async function settleAction(cid: number, fd: FormData) {
  const a = await actor(cid); let m = '';
  await attempt(path(cid), async () => { const r = await settle(a, form(fd)); m = r.diff ? `Utbetalningen ${kr(r.amount)} kr är bokförd – avviker ${kr(r.diff)} kr från fordran, stäm av med regionen` : `Utbetalningen ${kr(r.amount)} kr är bokförd och stämmer mot fordran`; });
  done(path(cid), m);
}
