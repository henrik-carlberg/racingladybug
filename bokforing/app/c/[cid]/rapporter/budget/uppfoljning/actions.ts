'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import * as svc from '@/lib/services/budget-followup';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const path = (cid: number, q = '') => `/c/${cid}/rapporter/budget/uppfoljning${q}`;
const actorFor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));

export async function noteAction(cid: number, fd: FormData) {
  const a = await actorFor(cid); const f = form(fd);
  const q = `?period=${encodeURIComponent(`${Number(f.year)}-${String(Number(f.month)).padStart(2, '0')}`)}`;
  await attempt(path(cid, q), () => svc.saveNote(a, f)); done(path(cid, q), 'Förklaringen är sparad');
}
export async function settingsAction(cid: number, fd: FormData) {
  const a = await actorFor(cid); await attempt(path(cid), () => svc.saveSettings(a, form(fd))); done(path(cid), 'Tröskeln är sparad');
}
