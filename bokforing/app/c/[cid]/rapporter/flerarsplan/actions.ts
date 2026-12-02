'use server';
import { redirect } from 'next/navigation';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { remove, save } from '@/lib/services/multiyear';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const path = (cid: number) => `/c/${cid}/rapporter/flerarsplan`;
export async function saveAction(cid: number, fd: FormData) {
  const a = userActor(await requireCompany(cid, { perm: 'ledger' }));
  let id = 0;
  await attempt(path(cid), async () => { id = await save(a, form(fd)); });
  redirect(`${path(cid)}?plan=${id}&ok=${encodeURIComponent('Scenariot är sparat')}`);
}
export async function removeAction(cid: number, id: number) { const a = userActor(await requireCompany(cid, { perm: 'ledger' })); await attempt(path(cid), () => remove(a, id)); done(path(cid), 'Scenariot är borttaget'); }
