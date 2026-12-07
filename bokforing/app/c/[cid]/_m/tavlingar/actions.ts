'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { kr } from '@/lib/format';
import { LOTTERY_LABELS } from '@/lib/contests';
import { addContest, addPrize, markReported } from '@/lib/services/contests';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const path = (cid: number) => `/c/${cid}/tavlingar`;
const actor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));
export async function contestAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Tävlingen är tillagd – ${LOTTERY_LABELS[await addContest(a, form(fd))].toLowerCase()}`; }); done(path(cid), m); }
export async function prizeAction(cid: number, contestId: number, fd: FormData) {
  const s = await requireCompany(cid, { perm: 'ledger' }); const a = userActor(s); let m = '';
  await attempt(path(cid), async () => { const r = await addPrize(a, contestId, form(fd), { payroll: s.can('payroll') }); m = r.employee ? 'Priset är registrerat – förmån för den anställda som ska med i lönen' : r.report ? `Priset är registrerat – årets priser till vinnaren är ${kr(r.total)} kr och ska redovisas i arbetsgivardeklarationen` : 'Priset är registrerat'; });
  done(path(cid), m);
}
export async function reportedAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); await attempt(path(cid), () => markReported(a, id, form(fd))); done(path(cid), 'Priset är markerat som redovisat'); }
