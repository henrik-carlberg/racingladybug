'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import * as svc from '@/lib/services/depreciation-forecast';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const path = (cid: number) => `/c/${cid}/anlaggningar/prognos`;
const actorFor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));

export async function dateAction(cid: number, id: number, fd: FormData) {
  const a = await actorFor(cid); await attempt(path(cid), () => svc.setPlannedDate(a, id, form(fd))); done(path(cid), 'Planerat datum är sparat');
}
export async function budgetAction(cid: number) {
  const a = await actorFor(cid); let n = 0; await attempt(path(cid), async () => { n = await svc.toBudget(a); }); done(path(cid), `Avskrivningarna är inlagda i budgeten (${n} månadsrader)`);
}
