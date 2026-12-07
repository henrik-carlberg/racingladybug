'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { kr } from '@/lib/format';
import { addLine, createOrder, invoiceOrder, valueWip } from '@/lib/services/installation';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const actor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));
const path = (cid: number) => `/c/${cid}/installation`;
export async function orderAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Serviceordern är skapad som order ${await createOrder(a, form(fd))}`; }); done(path(cid), m); }
export async function lineAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const k = await addLine(a, id, form(fd)); m = k === 'hours' ? 'Timmarna är registrerade' : k === 'material' ? 'Materialet är registrerat' : 'Resan är registrerad'; }); done(path(cid), m); }
export async function invoiceAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const r = await invoiceOrder(a, id, form(fd)); m = `Ordern är fakturerad – ${kr(r.gross)} kr${r.rot ? `, varav ROT ${kr(r.rot)} kr` : ''}`; }); done(path(cid), m); }
export async function wipAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Pågående arbeten är värderade till ${kr(await valueWip(a, form(fd)))} kr`; }); done(path(cid), m); }
