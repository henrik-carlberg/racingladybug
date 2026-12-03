'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { addPurchase, addToRun } from '@/lib/services/staff-purchases';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const path = (cid: number) => `/c/${cid}/lon/personalkop`;
export async function purchaseAction(cid: number, fd: FormData) {
  const s = await requireCompany(cid, { perm: 'payroll' });
  // Bokföring av försäljningen kräver även behörighet till bokföringen
  if (fd.get('book')) await requireCompany(cid, { perm: 'ledger' });
  const a = userActor(s);
  await attempt(path(cid), () => addPurchase(a, form(fd))); done(path(cid), 'Köpet är registrerat');
}
export async function runAction(cid: number, pid: number, fd: FormData) { const a = userActor(await requireCompany(cid, { perm: 'payroll' })); await attempt(path(cid), () => addToRun(a, pid, form(fd))); done(path(cid), 'Köpet är lagt på lönekörningen'); }
