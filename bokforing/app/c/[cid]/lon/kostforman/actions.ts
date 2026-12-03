'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { ValidationError } from '@/lib/errors';
import { addHousing, addToRun, isMonth, saveMeals } from '@/lib/services/meal-benefits';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const mo = (m: string) => { if (!isMonth(m)) throw new ValidationError('Ogiltig månad'); return m; };
const path = (cid: number, m: string) => `/c/${cid}/lon/kostforman?month=${encodeURIComponent(m)}`;
export async function mealAction(cid: number, m: string, eid: number, fd: FormData) { const a = userActor(await requireCompany(cid, { perm: 'payroll' })); await attempt(path(cid, m), () => saveMeals(a, mo(m), eid, form(fd))); done(path(cid, m), 'Måltiderna är sparade'); }
export async function housingAction(cid: number, m: string, fd: FormData) { const a = userActor(await requireCompany(cid, { perm: 'payroll' })); await attempt(path(cid, m), () => addHousing(a, form(fd))); done(path(cid, m), 'Bostaden är registrerad'); }
export async function runAction(cid: number, m: string, eid: number, fd: FormData) { const a = userActor(await requireCompany(cid, { perm: 'payroll' })); await attempt(path(cid, m), () => addToRun(a, eid, mo(m), form(fd))); done(path(cid, m), 'Förmånen är lagd på lönekörningen'); }
