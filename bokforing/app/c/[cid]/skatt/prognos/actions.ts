'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import * as svc from '@/lib/services/tax-forecast';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const path = (cid: number) => `/c/${cid}/skatt/prognos`;
const actorFor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));

export async function liquidityAction(cid: number, fd: FormData) {
  const a = await actorFor(cid); let n = 0;
  await attempt(path(cid), async () => { n = await svc.toLiquidity(a, Number(fd.get('pfond') ?? 0) || 0); });
  done(path(cid), `${n} inbetalningar är inlagda i likviditetsprognosen`);
}
export async function payAction(cid: number, fd: FormData) {
  const a = await actorFor(cid); await attempt(path(cid), () => svc.bookPayment(a, form(fd))); done(path(cid), 'Fyllnadsinbetalningen är bokförd');
}
