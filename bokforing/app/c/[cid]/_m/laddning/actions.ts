'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { kr } from '@/lib/format';
import { addPoint, entry, recognize, subscribe } from '@/lib/services/charging';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const actor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));
const path = (cid: number) => `/c/${cid}/laddning`;
const LABEL: Record<string, string> = { direct: 'Laddningen är bokförd', roaming: 'Roamingavräkningen är bokförd', electricity: 'Elfakturan är bokförd', invest: 'Investeringen är bokförd', grant: 'Bidraget är bokfört' };
export async function pointAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Laddpunkten ${await addPoint(a, form(fd))} är tillagd`; }); done(path(cid), m); }
export async function entryAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const r = await entry(a, id, form(fd)); m = `${LABEL[r.kind]}${r.vat ? ` – moms ${kr(r.vat)} kr` : ''}`; }); done(path(cid), m); }
export async function subscribeAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Abonnemanget är bokfört – moms ${kr(await subscribe(a, form(fd)))} kr`; }); done(path(cid), m); }
export async function recognizeAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `${kr(await recognize(a, form(fd)))} kr är intäktsfört`; }); done(path(cid), m); }
