'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { kr } from '@/lib/format';
import { addAthlete, addPayment, bookFees } from '@/lib/services/athlete-pay';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const path = (cid: number) => `/c/${cid}/forening/idrott`;
const booker = async (cid: number) => { const s = await requireCompany(cid, { perm: 'payroll' }); await requireCompany(cid, { perm: 'ledger' }); return userActor(s); };
export async function athleteAction(cid: number, fd: FormData) { const a = await booker(cid); await attempt(path(cid), () => addAthlete(a, form(fd))); done(path(cid), 'Idrottsutövaren är tillagd'); }
export async function paymentAction(cid: number, fd: FormData) {
  const a = await booker(cid); let m = '';
  await attempt(path(cid), async () => {
    const r = await addPayment(a, form(fd));
    m = r.tax ? `Utbetalningen är bokförd – skatteavdrag ${kr(r.tax)} kr${r.crossed ? '. Gränsen är nådd: arbetsgivaravgifter ska betalas på hela årets ersättning' : ''}` : `Utbetalningen är bokförd – ${kr(r.left)} kr kvar till gränsen`;
  });
  done(path(cid), m);
}
export async function feesAction(cid: number, athleteId: number, year: number, fd: FormData) { const a = await booker(cid); let m = ''; await attempt(path(cid), async () => { m = `Arbetsgivaravgifter ${kr(await bookFees(a, athleteId, year, form(fd)))} kr är bokförda`; }); done(path(cid), m); }
