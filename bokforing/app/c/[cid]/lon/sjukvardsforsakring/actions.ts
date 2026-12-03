'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { ValidationError } from '@/lib/errors';
import { isMonth } from '@/lib/services/meal-benefits';
import { addInsurance, addMember, addToRun, bookPremium, endMember } from '@/lib/services/health-insurance';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const mo = (m: string) => { if (!isMonth(m)) throw new ValidationError('Ogiltig månad'); return m; };
const path = (cid: number, m: string) => `/c/${cid}/lon/sjukvardsforsakring?month=${encodeURIComponent(m)}`;
const actor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'payroll' }));
export async function insuranceAction(cid: number, m: string, fd: FormData) { const a = await actor(cid); await attempt(path(cid, m), () => addInsurance(a, form(fd))); done(path(cid, m), 'Försäkringen är registrerad'); }
export async function memberAction(cid: number, m: string, iid: number, fd: FormData) { const a = await actor(cid); await attempt(path(cid, m), () => addMember(a, iid, form(fd))); done(path(cid, m), 'Den anställda är tillagd'); }
export async function endAction(cid: number, m: string, mid: number, fd: FormData) { const a = await actor(cid); await attempt(path(cid, m), () => endMember(a, mid, form(fd))); done(path(cid, m), 'Försäkringen är avslutad för den anställda'); }
export async function premiumAction(cid: number, m: string, iid: number, fd: FormData) {
  const s = await requireCompany(cid, { perm: 'payroll' }); await requireCompany(cid, { perm: 'ledger' });
  const a = userActor(s); await attempt(path(cid, m), () => bookPremium(a, iid, form(fd))); done(path(cid, m), 'Premien är bokförd');
}
export async function runAction(cid: number, m: string, mid: number, fd: FormData) { const a = await actor(cid); await attempt(path(cid, m), () => addToRun(a, mid, mo(m), form(fd))); done(path(cid, m), 'Förmånen är lagd på lönekörningen'); }
