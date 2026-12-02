'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { ValidationError } from '@/lib/errors';
import { addBenefit, addPayment, saveSettings } from '@/lib/services/wellness';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const path = (cid: number, y: number) => `/c/${cid}/lon/friskvard?year=${y}`;
const yr = (y: number) => { if (!Number.isInteger(y) || y < 2000 || y > 2100) throw new ValidationError('Ogiltigt år'); return y; };
export async function settingsAction(cid: number, y: number, fd: FormData) { const a = userActor(await requireCompany(cid, { perm: 'payroll' })); await attempt(path(cid, y), () => saveSettings(a, form(fd))); done(path(cid, y), 'Reglerna är sparade'); }
export async function paymentAction(cid: number, y: number, fd: FormData) { const a = userActor(await requireCompany(cid, { perm: 'payroll' })); await attempt(path(cid, y), () => addPayment(a, form(fd))); done(path(cid, y), 'Bidraget är registrerat'); }
export async function benefitAction(cid: number, y: number, eid: number, fd: FormData) { const a = userActor(await requireCompany(cid, { perm: 'payroll' })); await attempt(path(cid, y), () => addBenefit(a, eid, yr(y), form(fd))); done(path(cid, y), 'Förmånen är lagd på lönekörningen'); }
