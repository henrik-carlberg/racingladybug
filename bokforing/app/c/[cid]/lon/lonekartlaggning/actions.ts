'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { ValidationError } from '@/lib/errors';
import { addGroup, assign, saveSurvey } from '@/lib/services/pay-equity';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const path = (cid: number, y: number) => `/c/${cid}/lon/lonekartlaggning?year=${y}`;
const yr = (y: number) => { if (!Number.isInteger(y) || y < 2000 || y > 2100) throw new ValidationError('Ogiltigt år'); return y; };
export async function groupAction(cid: number, y: number, fd: FormData) { const a = userActor(await requireCompany(cid, { perm: 'payroll' })); await attempt(path(cid, y), () => addGroup(a, form(fd))); done(path(cid, y), 'Gruppen är sparad'); }
export async function assignAction(cid: number, y: number, fd: FormData) { const a = userActor(await requireCompany(cid, { perm: 'payroll' })); await attempt(path(cid, y), () => assign(a, form(fd))); done(path(cid, y), 'Grupperna är sparade'); }
export async function surveyAction(cid: number, y: number, fd: FormData) { const a = userActor(await requireCompany(cid, { perm: 'payroll' })); await attempt(path(cid, y), () => saveSurvey(a, yr(y), form(fd))); done(path(cid, y), 'Kartläggningen är sparad'); }
