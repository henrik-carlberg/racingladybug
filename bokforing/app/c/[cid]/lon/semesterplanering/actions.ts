'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { approve, setMaxAway } from '@/lib/services/vacation-planning';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const path = (cid: number) => `/c/${cid}/lon/semesterplanering`;
export async function maxAwayAction(cid: number, fd: FormData) { const a = userActor(await requireCompany(cid, { perm: 'payroll' })); await attempt(path(cid), () => setMaxAway(a, form(fd))); done(path(cid), 'Inställningen är sparad'); }
export async function decideAction(cid: number, id: number, ok: boolean) { const a = userActor(await requireCompany(cid, { perm: 'payroll' })); await attempt(path(cid), () => approve(a, id, ok)); done(path(cid), ok ? 'Semestern är godkänd' : 'Ansökan är avslagen'); }
