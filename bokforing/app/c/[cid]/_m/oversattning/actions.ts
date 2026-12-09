'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { kr } from '@/lib/format';
import { freelance, invoice, job } from '@/lib/services/translation';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const actor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));
const path = (cid: number) => `/c/${cid}/oversattning`;
export async function jobAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Uppdraget är registrerat – ${kr(await job(a, form(fd)))} kr exkl. moms`; }); done(path(cid), m); }
export async function costAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Översättarens faktura är bokförd – ${kr(await freelance(a, id, form(fd)))} kr exkl. moms`; }); done(path(cid), m); }
export async function invoiceAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const v = await invoice(a, id, form(fd)); m = v ? `Uppdraget är fakturerat – moms ${kr(v)} kr` : 'Uppdraget är fakturerat utan moms'; }); done(path(cid), m); }
