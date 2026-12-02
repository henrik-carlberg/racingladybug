'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { setInsured } from '@/lib/services/insured-values';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
export async function insuredAction(cid: number, id: number, fd: FormData) {
  const a = userActor(await requireCompany(cid, { perm: 'ledger' }));
  const path = `/c/${cid}/forsakringar/varden`;
  await attempt(path, () => setInsured(a, id, form(fd)));
  done(path, 'Försäkringsbeloppet är sparat');
}
