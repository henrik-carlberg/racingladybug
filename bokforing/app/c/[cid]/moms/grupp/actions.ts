'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { ISSUE_LABELS } from '@/lib/vat-group';
import { addMember, leave, markReported, saveGroup, saveMemberReturn } from '@/lib/services/vat-group';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const path = (cid: number, period?: string) => `/c/${cid}/moms/grupp${period ? `?period=${period}` : ''}`;
const actor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));
const warn = (iss: (keyof typeof ISSUE_LABELS)[]) => iss.length ? ` – OBS: ${iss.map((i) => ISSUE_LABELS[i].toLowerCase()).join(', ')}` : '';
export async function groupAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const r = await saveGroup(a, form(fd)); m = warn(r.issues); }); done(path(cid), 'Gruppen är sparad' + m); }
export async function memberAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const r = await addMember(a, form(fd)); m = warn(r.issues); }); done(path(cid), 'Medlemmen är tillagd – anmäl ändringen till Skatteverket' + m); }
export async function leaveAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); await attempt(path(cid), () => leave(a, id, form(fd))); done(path(cid), 'Utträdet är registrerat – anmäl ändringen till Skatteverket'); }
export async function reportedAction(cid: number, id: number) { const a = await actor(cid); await attempt(path(cid), () => markReported(a, id)); done(path(cid), 'Ändringen är markerad som anmäld'); }
export async function returnAction(cid: number, period: string, memberId: number, fd: FormData) { const a = await actor(cid); await attempt(path(cid, period), () => saveMemberReturn(a, memberId, period, form(fd))); done(path(cid, period), `Momsen för ${period} är sparad`); }
