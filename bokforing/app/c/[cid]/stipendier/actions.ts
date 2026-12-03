'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { kr } from '@/lib/format';
import { VERDICT_LABELS } from '@/lib/scholarships';
import { addFund, award, markReported } from '@/lib/services/scholarships';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const path = (cid: number) => `/c/${cid}/stipendier`;
const actor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));
export async function fundAction(cid: number, fd: FormData) { const a = await actor(cid); await attempt(path(cid), () => addFund(a, form(fd))); done(path(cid), 'Fonden är tillagd'); }
export async function awardAction(cid: number, fd: FormData) {
  const a = await actor(cid); let m = '';
  await attempt(path(cid), async () => { const r = await award(a, form(fd)); m = `Stipendiet är beslutat – ${VERDICT_LABELS[r.verdict].toLowerCase()}. Kvar i fonden ${kr(r.left)} kr`; });
  done(path(cid), m);
}
export async function reportedAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); await attempt(path(cid), () => markReported(a, id, form(fd))); done(path(cid), 'Stipendiet är markerat som redovisat'); }
