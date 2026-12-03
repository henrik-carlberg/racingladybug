'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { kr } from '@/lib/format';
import { markPaid, markReceived, markRequested, register } from '@/lib/services/green-tech';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const path = (cid: number) => `/c/${cid}/fakturor/gron-teknik`;
const booker = async (cid: number) => { const s = await requireCompany(cid, { perm: 'invoicing' }); await requireCompany(cid, { perm: 'ledger' }); return userActor(s); };
export async function registerAction(cid: number, fd: FormData) {
  const a = await booker(cid);
  let msg = '';
  await attempt(path(cid), async () => { const r = await register(a, form(fd)); msg = `Avdrag ${kr(r.reduction)} kr är bokfört mot fordran på Skatteverket${r.capped ? ' (begränsat av årets tak på 50 000 kr)' : ''}`; });
  done(path(cid), msg);
}
export async function paidAction(cid: number, id: number, fd: FormData) { const a = await booker(cid); await attempt(path(cid), () => markPaid(a, id, form(fd))); done(path(cid), 'Kundens betalning är noterad'); }
export async function requestedAction(cid: number, id: number, fd: FormData) { const a = await booker(cid); await attempt(path(cid), () => markRequested(a, id, form(fd))); done(path(cid), 'Begäran om utbetalning är noterad'); }
export async function receivedAction(cid: number, id: number, fd: FormData) { const a = await booker(cid); await attempt(path(cid), () => markReceived(a, id, form(fd))); done(path(cid), 'Utbetalningen från Skatteverket är bokförd'); }
