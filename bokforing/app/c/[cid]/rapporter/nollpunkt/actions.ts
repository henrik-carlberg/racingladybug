'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { markAccount } from '@/lib/services/break-even';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
export async function markAction(cid: number, fd: FormData) {
  const a = userActor(await requireCompany(cid, { perm: 'ledger' }));
  const path = `/c/${cid}/rapporter/nollpunkt`;
  await attempt(path, () => markAccount(a, form(fd)));
  done(path, 'Kontot är uppdaterat');
}
