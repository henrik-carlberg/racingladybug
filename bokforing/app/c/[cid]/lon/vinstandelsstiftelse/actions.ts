'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { kr } from '@/lib/format';
import { allocate, pay, savePlan } from '@/lib/services/profit-sharing';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const path = (cid: number) => `/c/${cid}/lon/vinstandelsstiftelse`;
const booker = async (cid: number) => { const s = await requireCompany(cid, { perm: 'payroll' }); await requireCompany(cid, { perm: 'ledger' }); return userActor(s); };
export async function planAction(cid: number, fd: FormData) { const a = await booker(cid); await attempt(path(cid), () => savePlan(a, form(fd))); done(path(cid), 'Villkoren är sparade'); }
export async function allocateAction(cid: number, fd: FormData) {
  const a = await booker(cid);
  let msg = '';
  await attempt(path(cid), async () => { const r = await allocate(a, form(fd)); msg = `Avsättning ${kr(r.amount)} kr och särskild löneskatt ${kr(r.tax)} kr är bokförda`; });
  done(path(cid), msg);
}
export async function payAction(cid: number, id: number, fd: FormData) { const a = await booker(cid); await attempt(path(cid), () => pay(a, id, form(fd))); done(path(cid), 'Inbetalningen till stiftelsen är bokförd'); }
