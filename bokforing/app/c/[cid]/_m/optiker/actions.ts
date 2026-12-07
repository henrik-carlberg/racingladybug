'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { kr } from '@/lib/format';
import { deliver, sell, sellSub, subsidyPaid } from '@/lib/services/optician';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const actor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));
const path = (cid: number) => `/c/${cid}/optiker`;
export async function saleAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const r = await sell(a, form(fd)); m = r.vat ? `Försäljningen är bokförd – moms ${kr(r.vat)} kr${r.subsidy ? `, glasögonbidrag ${kr(r.subsidy)} kr att få från regionen` : ''}` : 'Synundersökningen är bokförd utan moms'; }); done(path(cid), m); }
export async function subsidyAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Bidraget ${kr(await subsidyPaid(a, id, form(fd)))} kr från regionen är bokfört`; }); done(path(cid), m); }
export async function subAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Linsabonnemanget är sålt – moms ${kr(await sellSub(a, form(fd)))} kr, resten är förskott`; }); done(path(cid), m); }
export async function deliverAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Leveransen är bokförd – ${kr(await deliver(a, id, form(fd)))} kr intäktsfört`; }); done(path(cid), m); }
