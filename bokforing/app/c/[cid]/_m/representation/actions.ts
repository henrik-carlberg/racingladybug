'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { add } from '@/lib/services/business-gifts';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
export async function addAction(cid: number, fd: FormData) {
  const a = userActor(await requireCompany(cid, { perm: 'ledger' }));
  const path = `/c/${cid}/representation`;
  await attempt(path, () => add(a, form(fd)));
  done(path, 'Representationen är registrerad');
}
