'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { kr } from '@/lib/format';
import { addListing, cancel, close, sell } from '@/lib/services/realtor';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const actor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));
const path = (cid: number) => `/c/${cid}/maklare`;
export async function listingAction(cid: number, fd: FormData) { const a = await actor(cid); await attempt(path(cid), () => addListing(a, form(fd))); done(path(cid), 'Uppdraget är registrerat'); }
export async function sellAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Objektet är sålt – provision ${kr(await sell(a, id, form(fd)))} kr exkl. moms vid tillträdet`; }); done(path(cid), m); }
export async function closeAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const r = await close(a, id, form(fd)); m = `Provisionen är fakturerad – ${kr(r.gross)} kr inkl. moms${r.offset ? `, ${kr(r.offset)} kr kvittat mot handpenningen` : ''}; ${kr(r.toSeller)} kr betalas ut till säljaren`; }); done(path(cid), m); }
export async function cancelAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const d = await cancel(a, id, form(fd)); m = d ? `Uppdraget är avbrutet – handpenningen ${kr(d)} kr betalas tillbaka till köparen` : 'Uppdraget är avbrutet'; }); done(path(cid), m); }
