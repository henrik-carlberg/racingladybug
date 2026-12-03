'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { add, update } from '@/lib/services/posted-workers';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const path = (cid: number) => `/c/${cid}/lon/utsanda`;
const actor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'payroll' }));
export async function addAction(cid: number, fd: FormData) { const a = await actor(cid); await attempt(path(cid), () => add(a, form(fd))); done(path(cid), 'Utlandsarbetet är registrerat'); }
export async function updateAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); await attempt(path(cid), () => update(a, id, form(fd))); done(path(cid), 'Uppgifterna är sparade'); }
