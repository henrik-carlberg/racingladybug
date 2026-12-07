'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { kr } from '@/lib/format';
import { confirm, deliver, print, quote } from '@/lib/services/print-shop';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const actor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));
const path = (cid: number) => `/c/${cid}/tryckeri`;
export async function quoteAction(cid: number, fd: FormData) { const a = await actor(cid); await attempt(path(cid), () => quote(a, form(fd))); done(path(cid), 'Offerten är registrerad'); }
export async function confirmAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); await attempt(path(cid), () => confirm(a, id, form(fd))); done(path(cid), 'Jobbet är orderbekräftat'); }
export async function printAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const p = await print(a, id, form(fd)); m = `Jobbet är tryckt – makulatur ${String(p).replace('.', ',')} %`; }); done(path(cid), m); }
export async function deliverAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Jobbet är levererat och fakturerat – ${kr(await deliver(a, id, form(fd)))} kr inkl. moms`; }); done(path(cid), m); }
