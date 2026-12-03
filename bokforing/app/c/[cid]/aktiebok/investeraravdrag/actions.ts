'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { addIssue, addSubscription, event, markKu } from '@/lib/services/investor-deduction';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const path = (cid: number) => `/c/${cid}/aktiebok/investeraravdrag`;
const actor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));
export async function issueAction(cid: number, fd: FormData) { const a = await actor(cid); await attempt(path(cid), () => addIssue(a, form(fd))); done(path(cid), 'Emissionen är registrerad'); }
export async function subAction(cid: number, issueId: number, fd: FormData) {
  const a = await actor(cid); let m = '';
  await attempt(path(cid), async () => { const r = await addSubscription(a, issueId, form(fd)); m = r.votesOk ? '' : ' – OBS: investeraren har med närstående mer än 40 % av rösterna och får inget avdrag'; });
  done(path(cid), 'Förvärvet är registrerat' + m);
}
export async function eventAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); await attempt(path(cid), () => event(a, id, form(fd))); done(path(cid), 'Händelsen är registrerad – meddela investeraren att avdraget kan återföras'); }
export async function kuAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); await attempt(path(cid), () => markKu(a, id, form(fd))); done(path(cid), 'Kontrolluppgiften är markerad som lämnad'); }
