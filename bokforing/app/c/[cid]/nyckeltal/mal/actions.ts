'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { setTarget } from '@/lib/services/kpi-targets';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
export async function targetAction(cid: number, fd: FormData) {
  const a = userActor(await requireCompany(cid, { perm: 'ledger' }));
  const path = `/c/${cid}/nyckeltal/mal`;
  await attempt(path, () => setTarget(a, form(fd)));
  done(path, 'Målet är sparat');
}
