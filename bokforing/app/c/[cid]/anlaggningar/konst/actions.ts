'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { dispose, register } from '@/lib/services/artworks';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const path = (cid: number) => `/c/${cid}/anlaggningar/konst`;
const actor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));
export async function registerAction(cid: number, fd: FormData) {
  const a = await actor(cid);
  let msg = '';
  await attempt(path(cid), async () => { const r = await register(a, form(fd)); msg = `Konstverket är registrerat – ${r.reason}`; });
  done(path(cid), msg);
}
export async function disposeAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); await attempt(path(cid), () => dispose(a, id, form(fd))); done(path(cid), 'Konstverket är avyttrat och bokat bort'); }
