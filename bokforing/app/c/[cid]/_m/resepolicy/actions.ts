'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { save } from '@/lib/services/travel-policy';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
export async function saveAction(cid: number, fd: FormData) {
  const a = userActor(await requireCompany(cid, { owner: true }));
  const path = `/c/${cid}/resepolicy`;
  await attempt(path, () => save(a, form(fd)));
  done(path, 'Resepolicyn är sparad');
}
