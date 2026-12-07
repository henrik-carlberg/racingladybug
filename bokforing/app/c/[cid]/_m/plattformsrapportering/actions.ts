'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { addSeller, markFiled, saveRate, saveSale, updateSeller } from '@/lib/services/platform-reporting';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const path = (cid: number, y: number) => `/c/${cid}/plattformsrapportering?year=${y}`;
const actor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));
export async function rateAction(cid: number, y: number, fd: FormData) { const a = await actor(cid); await attempt(path(cid, y), () => saveRate(a, form(fd))); done(path(cid, y), 'Eurokursen är sparad'); }
export async function sellerAction(cid: number, y: number, fd: FormData) { const a = await actor(cid); await attempt(path(cid, y), () => addSeller(a, form(fd))); done(path(cid, y), 'Säljaren är tillagd'); }
export async function updateSellerAction(cid: number, y: number, id: number, fd: FormData) { const a = await actor(cid); await attempt(path(cid, y), () => updateSeller(a, id, form(fd))); done(path(cid, y), 'Säljaren är uppdaterad'); }
export async function saleAction(cid: number, y: number, fd: FormData) { const a = await actor(cid); await attempt(path(cid, y), () => saveSale(a, y, form(fd))); done(path(cid, y), 'Ersättningen är sparad'); }
export async function filedAction(cid: number, y: number, fd: FormData) { const a = await actor(cid); await attempt(path(cid, y), () => markFiled(a, y, form(fd))); done(path(cid, y), `Rapporten för ${y} är markerad som lämnad`); }
