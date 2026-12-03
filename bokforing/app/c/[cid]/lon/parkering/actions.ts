'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { ValidationError } from '@/lib/errors';
import { isMonth } from '@/lib/services/meal-benefits';
import { addCharging, addSpace, assignSpace, chargingToRun, parkingToRun } from '@/lib/services/parking';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const mo = (m: string) => { if (!isMonth(m)) throw new ValidationError('Ogiltig månad'); return m; };
const path = (cid: number, m: string) => `/c/${cid}/lon/parkering?month=${encodeURIComponent(m)}`;
const actor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'payroll' }));
export async function spaceAction(cid: number, m: string, fd: FormData) { const a = await actor(cid); await attempt(path(cid, m), () => addSpace(a, form(fd))); done(path(cid, m), 'Platsen är registrerad'); }
export async function assignAction(cid: number, m: string, sid: number, fd: FormData) { const a = await actor(cid); await attempt(path(cid, m), () => assignSpace(a, sid, form(fd))); done(path(cid, m), 'Platsen är sparad'); }
export async function chargingAction(cid: number, m: string, fd: FormData) { const a = await actor(cid); await attempt(path(cid, m), () => addCharging(a, form(fd))); done(path(cid, m), 'Laddningen är registrerad'); }
export async function parkingRunAction(cid: number, m: string, sid: number, fd: FormData) { const a = await actor(cid); await attempt(path(cid, m), () => parkingToRun(a, sid, mo(m), form(fd))); done(path(cid, m), 'Förmånen är lagd på lönekörningen'); }
export async function chargingRunAction(cid: number, m: string, eid: number, fd: FormData) { const a = await actor(cid); await attempt(path(cid, m), () => chargingToRun(a, eid, mo(m), form(fd))); done(path(cid, m), 'Förmånen är lagd på lönekörningen'); }
