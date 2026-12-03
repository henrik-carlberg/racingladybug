'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { decide, register, updateSteps } from '@/lib/services/capital-change';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const path = (cid: number) => `/c/${cid}/aktiebok/kapitalandring`;
const owner = async (cid: number) => userActor(await requireCompany(cid, { owner: true, perm: 'ledger' }));
export async function decideAction(cid: number, fd: FormData) { const a = await owner(cid); await attempt(path(cid), () => decide(a, form(fd))); done(path(cid), 'Beslutet är registrerat – upprätta protokoll och anmäl till Bolagsverket'); }
export async function stepsAction(cid: number, id: number, fd: FormData) { const a = await owner(cid); await attempt(path(cid), () => updateSteps(a, id, form(fd))); done(path(cid), 'Checklistan är sparad'); }
export async function registerAction(cid: number, id: number, fd: FormData) { const a = await owner(cid); await attempt(path(cid), () => register(a, id, form(fd))); done(path(cid), 'Ändringen är bokförd och aktieboken uppdaterad'); }
