'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { kr } from '@/lib/format';
import { batch, deliver, measure, sell } from '@/lib/services/sawmill';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const actor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));
const path = (cid: number) => `/c/${cid}/sagverk`;
export async function deliverAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Leveransen är registrerad som nummer ${await deliver(a, form(fd))}`; }); done(path(cid), m); }
export async function measureAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const r = await measure(a, id, form(fd)); m = `Inmätningen är bokförd – ${kr(r.net)} kr exkl. moms${r.vat ? `, moms ${kr(r.vat)} kr` : ', ingen moms'}`; }); done(path(cid), m); }
export async function batchAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Sågningen är registrerad – utbyte ${String(await batch(a, form(fd))).replace('.', ',')} %`; }); done(path(cid), m); }
export async function sellAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Försäljningen är fakturerad – ${kr(await sell(a, form(fd)))} kr inkl. moms`; }); done(path(cid), m); }
