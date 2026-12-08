'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { kr } from '@/lib/format';
import { insurerPaid, returnCar, saveCar, startRental } from '@/lib/services/car-rental';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const actor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));
const path = (cid: number) => `/c/${cid}/biluthyrning`;
export async function carAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `${await saveCar(a, form(fd))} är sparad`; }); done(path(cid), m); }
export async function startAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `${await startRental(a, form(fd))} är uthyrd`; }); done(path(cid), m); }
export async function returnAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const r = await returnCar(a, id, form(fd));
  m = `Hyran är avslutad – ${r.days} dygn, ${r.extra} extra km, att betala ${kr(r.due)} kr${r.refund ? `, deposition tillbaka ${kr(r.refund)} kr` : ''}${r.receivable ? `, kvar att fakturera ${kr(r.receivable)} kr` : ''}${r.insurer ? `, försäkringsbolaget ${kr(r.insurer)} kr` : ''}`; }); done(path(cid), m); }
export async function paidAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Försäkringsbolagets betalning på ${kr(await insurerPaid(a, id, form(fd)))} kr är bokförd`; }); done(path(cid), m); }
