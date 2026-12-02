'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { check } from '@/lib/services/supplier-statements';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
export async function checkAction(cid: number, fd: FormData) {
  const a = userActor(await requireCompany(cid, { perm: 'purchasing' }));
  const path = `/c/${cid}/leverantorer/saldobesked`;
  let ok = false;
  await attempt(path, async () => { ok = (await check(a, form(fd))).ok; });
  done(path, ok ? 'Saldobeskedet stämmer med reskontran' : 'Avstämningen är sparad – se avvikelserna nedan');
}
