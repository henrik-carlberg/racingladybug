'use server';
import { requireCompany } from '@/lib/server/auth';
import { attempt, done } from '@/lib/server/action';
import { remind } from '@/lib/services/time-reminders';

export async function remindAction(cid: number) {
  const { company } = await requireCompany(cid, { perm: 'payroll' });
  const path = `/c/${cid}/lon/tidrapporter`;
  let n = 0;
  await attempt(path, async () => { n = await remind(company.id); });
  done(path, n ? `${n} påminnelser är skickade` : 'Alla som saknar tid är redan påminda');
}
