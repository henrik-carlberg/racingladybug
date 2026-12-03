'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { kr } from '@/lib/format';
import { RISK_LABELS } from '@/lib/chair-rental';
import { addTenant, chargeMonth, markPaid, update } from '@/lib/services/chair-rental';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const path = (cid: number) => `/c/${cid}/hyrstol`;
const actor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));
export async function tenantAction(cid: number, fd: FormData) {
  const a = await actor(cid); let m = '';
  await attempt(path(cid), async () => { const r = await addTenant(a, form(fd)); m = `Stolhyresgästen är tillagd – risk för anställning: ${RISK_LABELS[r.risk].toLowerCase()}${r.fTax ? '' : '. OBS: F-skatt saknas'}`; });
  done(path(cid), m);
}
export async function updateAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const r = await update(a, id, form(fd)); m = `Uppgifterna är sparade – risk för anställning: ${RISK_LABELS[r.risk].toLowerCase()}`; }); done(path(cid), m); }
export async function chargeAction(cid: number, period: string) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const r = await chargeMonth(a, period); m = `Stolhyran för ${period} är debiterad – ${r.count} hyresgäster, ${kr(r.total)} kr inkl. moms`; }); done(path(cid), m); }
export async function paidAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); await attempt(path(cid), () => markPaid(a, id, form(fd))); done(path(cid), 'Betalningen är bokförd'); }
