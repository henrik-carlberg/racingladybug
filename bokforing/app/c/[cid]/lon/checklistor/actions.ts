'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { mark } from '@/lib/services/employee-checklists';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
export async function markAction(cid: number, checklistId: number, key: string, fd: FormData) {
  const a = userActor(await requireCompany(cid, { perm: 'payroll' }));
  const path = `/c/${cid}/lon/checklistor`;
  await attempt(path, () => mark(a, checklistId, key, form(fd)));
  done(path, 'Checklistan är uppdaterad');
}
