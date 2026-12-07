'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { kr } from '@/lib/format';
import { addCost, addJob, addTruck, invoiceCustomer, reportDamage, settleDamage } from '@/lib/services/haulage';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const actor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));
const path = (cid: number) => `/c/${cid}/akeri`;
export async function truckAction(cid: number, fd: FormData) { const a = await actor(cid); await attempt(path(cid), () => addTruck(a, form(fd))); done(path(cid), 'Lastbilen är tillagd'); }
export async function jobAction(cid: number, fd: FormData) { const a = await actor(cid); await attempt(path(cid), () => addJob(a, form(fd))); done(path(cid), 'Körningen är registrerad'); }
export async function invoiceAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Fraktfakturan är bokförd – ${kr(await invoiceCustomer(a, form(fd)))} kr inkl. moms`; }); done(path(cid), m); }
export async function costAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Kostnaden är bokförd – ingående moms ${kr(await addCost(a, form(fd)))} kr`; }); done(path(cid), m); }
export async function damageAction(cid: number, jobId: number, fd: FormData) { const a = await actor(cid); await attempt(path(cid), () => reportDamage(a, jobId, form(fd))); done(path(cid), 'Godsskadan är anmäld och avsatt'); }
export async function settleAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const d = await settleDamage(a, id, form(fd)); m = d === 0 ? 'Skadan är reglerad enligt avsättningen' : d > 0 ? `Skadan är reglerad – ${kr(d)} kr mer än avsatt` : `Skadan är reglerad – ${kr(-d)} kr av avsättningen återförs`; }); done(path(cid), m); }
