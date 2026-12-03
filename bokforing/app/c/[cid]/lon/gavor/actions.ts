'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { addBenefit, addGift } from '@/lib/services/staff-gifts';
import { bool } from '@/lib/services/input';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const path = (cid: number) => `/c/${cid}/lon/gavor`;
export async function giftAction(cid: number, fd: FormData) {
  const a = userActor(await requireCompany(cid, { perm: 'payroll' }));
  // Bokföring kräver även bokföringsbehörighet – kontrollera samma tolkade värde som tjänsten använder
  const input = form(fd);
  if (bool(input, 'book')) await requireCompany(cid, { perm: 'ledger' });
  await attempt(path(cid), () => addGift(a, input));
  done(path(cid), 'Gåvan är registrerad');
}
export async function benefitAction(cid: number, gid: number, fd: FormData) { const a = userActor(await requireCompany(cid, { perm: 'payroll' })); await attempt(path(cid), () => addBenefit(a, gid, form(fd))); done(path(cid), 'Förmånen är lagd på lönekörningen'); }
