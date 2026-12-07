'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { addCost, book, removeCost, save } from '@/lib/services/home-office';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const path = (cid: number, y: number) => `/c/${cid}/arbetsrum?year=${y}`;
const actor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));
export async function saveAction(cid: number, y: number, fd: FormData) { const a = await actor(cid); await attempt(path(cid, y), () => save(a, y, form(fd))); done(path(cid, y), 'Uppgifterna är sparade'); }
export async function costAction(cid: number, y: number, fd: FormData) { const a = await actor(cid); await attempt(path(cid, y), () => addCost(a, y, form(fd))); done(path(cid, y), 'Kostnaden är tillagd'); }
export async function removeAction(cid: number, y: number, id: number) { const a = await actor(cid); await attempt(path(cid, y), () => removeCost(a, y, id)); done(path(cid, y), 'Kostnaden är borttagen'); }
export async function bookAction(cid: number, y: number, fd: FormData) { const a = await actor(cid); await attempt(path(cid, y), () => book(a, y, form(fd))); done(path(cid, y), 'Skälig del av bostadskostnaden är bokförd mot egen insättning'); }
