'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { kr } from '@/lib/format';
import { addAssignment, invoice, reportHours } from '@/lib/services/staffing';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const path = (cid: number) => `/c/${cid}/bemanning`;
const actor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));
export async function assignmentAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Uppdraget är tillagt – täckningsgrad ${String(await addAssignment(a, form(fd))).replace('.', ',')} %`; }); done(path(cid), m); }
export async function hoursAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); await attempt(path(cid), () => reportHours(a, id, form(fd))); done(path(cid), 'Timmarna är rapporterade'); }
export async function invoiceAction(cid: number, id: number, fd: FormData) {
  const a = await actor(cid); let m = '';
  await attempt(path(cid), async () => { const r = await invoice(a, id, form(fd)); m = r.construction ? `Faktureringen ${kr(r.net)} kr är bokförd utan moms – omvänd skattskyldighet` : `Faktureringen ${kr(r.net)} kr plus moms ${kr(r.vat)} kr är bokförd`; });
  done(path(cid), m);
}
