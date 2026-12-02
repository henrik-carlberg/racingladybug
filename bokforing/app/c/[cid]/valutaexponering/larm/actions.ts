'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { evaluate, setLimit } from '@/lib/services/fx-alerts';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const path = (cid: number) => `/c/${cid}/valutaexponering/larm`;
export async function limitAction(cid: number, fd: FormData) { const a = userActor(await requireCompany(cid, { perm: 'ledger' })); await attempt(path(cid), async () => { await setLimit(a, form(fd)); await evaluate(a.companyId); }); done(path(cid), 'Gränsen är sparad'); }
export async function checkAction(cid: number) { const a = userActor(await requireCompany(cid, { perm: 'ledger' })); let n = 0; await attempt(path(cid), async () => { n = await evaluate(a.companyId); }); done(path(cid), n ? `${n} nya larm` : 'Inga nya larm'); }
