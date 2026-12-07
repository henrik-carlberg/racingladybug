'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { kr } from '@/lib/format';
import { addPayee, addPayment, markReported } from '@/lib/services/artist-tax';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const path = (cid: number) => `/c/${cid}/a-sink`;
const booker = async (cid: number) => { const s = await requireCompany(cid, { perm: 'payroll' }); await requireCompany(cid, { perm: 'ledger' }); return userActor(s); };
export async function payeeAction(cid: number, fd: FormData) { const a = await booker(cid); await attempt(path(cid), () => addPayee(a, form(fd))); done(path(cid), 'Mottagaren är tillagd'); }
export async function paymentAction(cid: number, fd: FormData) {
  const a = await booker(cid);
  let msg = '';
  await attempt(path(cid), async () => { const r = await addPayment(a, form(fd)); msg = `Utbetalningen är bokförd – A-SINK ${kr(r.tax)} kr, att betala ut ${kr(r.net)} kr${r.employerFee ? `, arbetsgivaravgifter ${kr(r.employerFee)} kr` : ''}`; });
  done(path(cid), msg);
}
export async function reportedAction(cid: number, period: string, fd: FormData) { const a = await booker(cid); await attempt(path(cid), () => markReported(a, period, form(fd))); done(path(cid), `A-SINK för ${period} är markerad som redovisad`); }
