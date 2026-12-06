'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { kr } from '@/lib/format';
import { addNetworkOrder, addWaste, bookDay, settle } from '@/lib/services/florist';
import { WASTE_WARN_PCT } from '@/lib/florist';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const actor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));
const path = (cid: number) => `/c/${cid}/blomster`;
export async function dayAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Dagskassan är bokförd – moms ${kr(await bookDay(a, form(fd)))} kr`; }); done(path(cid), m); }
export async function networkAction(cid: number, fd: FormData) { const a = await actor(cid); await attempt(path(cid), () => addNetworkOrder(a, form(fd))); done(path(cid), 'Nätverksordern är bokförd'); }
export async function settleAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const n = await settle(a, form(fd)); m = n >= 0 ? `Avräkningen är bokförd – nätverket betalar ${kr(n)} kr` : `Avräkningen är bokförd – vi betalar ${kr(-n)} kr till nätverket`; }); done(path(cid), m); }
export async function wasteAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const s = await addWaste(a, form(fd)); m = `Svinnet är bokfört – ${String(s).replace('.', ',')} % av månadens försäljning${s > WASTE_WARN_PCT ? ' (över varningsgränsen)' : ''}`; }); done(path(cid), m); }
