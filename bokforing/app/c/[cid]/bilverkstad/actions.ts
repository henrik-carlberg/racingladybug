'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { kr } from '@/lib/format';
import { addLine, deliver, finish, open } from '@/lib/services/car-workshop';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const actor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));
const path = (cid: number) => `/c/${cid}/bilverkstad`;
export async function openAction(cid: number, fd: FormData) { const a = await actor(cid); await attempt(path(cid), () => open(a, form(fd))); done(path(cid), 'Arbetsordern är öppnad'); }
export async function lineAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); await attempt(path(cid), () => addLine(a, id, form(fd))); done(path(cid), 'Raden är tillagd'); }
export async function finishAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); await attempt(path(cid), () => finish(a, id, form(fd))); done(path(cid), 'Arbetsordern är färdig'); }
export async function deliverAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Bilen är utlämnad och fakturerad – ${kr(await deliver(a, id, form(fd)))} kr inkl. moms`; }); done(path(cid), m); }
