'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { kr } from '@/lib/format';
import { addUnit, report } from '@/lib/services/schools';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const path = (cid: number) => `/c/${cid}/skola`;
const actor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));
export async function unitAction(cid: number, fd: FormData) { const a = await actor(cid); await attempt(path(cid), () => addUnit(a, form(fd))); done(path(cid), 'Enheten är tillagd'); }
export async function reportAction(cid: number, unitId: number, fd: FormData) {
  const a = await actor(cid); let m = '';
  await attempt(path(cid), async () => { const r = await report(a, unitId, form(fd)); m = `Bidraget ${kr(r.amount)} kr och momskompensation ${kr(r.compensation)} kr är bokförda${r.deviation ? ` – avviker ${kr(r.deviation)} kr från elevantalet` : ''}`; });
  done(path(cid), m);
}
