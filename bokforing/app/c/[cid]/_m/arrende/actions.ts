'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { kr } from '@/lib/format';
import { addLease, bookYear, periodize } from '@/lib/services/land-lease';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const path = (cid: number) => `/c/${cid}/arrende`;
const actor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));
export async function leaseAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Avtalet är tillagt – säg upp senast ${await addLease(a, form(fd))}`; }); done(path(cid), m); }
export async function yearAction(cid: number, id: number, fd: FormData) {
  const a = await actor(cid); let m = '';
  await attempt(path(cid), async () => { const r = await bookYear(a, id, form(fd)); m = `Årsavgiften ${kr(r.net)} kr${r.vat ? ` plus moms ${kr(r.vat)} kr` : ' utan moms'} är bokförd${r.prepaid ? ' som förskott' : ''}`; });
  done(path(cid), m);
}
export async function periodizeAction(cid: number, id: number, year: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Förskottet ${kr(await periodize(a, id, year, form(fd)))} kr är periodiserat`; }); done(path(cid), m); }
