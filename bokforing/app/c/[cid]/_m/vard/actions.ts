'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { kr } from '@/lib/format';
import { addTreatment, bookAdjustment, sell } from '@/lib/services/healthcare';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const path = (cid: number) => `/c/${cid}/vard`;
const actor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));
export async function treatmentAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = (await addTreatment(a, form(fd))) ? 'Behandlingen är tillagd. OBS: namnet tyder på en estetisk behandling – kontrollera att den har ett medicinskt syfte' : 'Behandlingen är tillagd'; }); done(path(cid), m); }
export async function saleAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const r = await sell(a, form(fd)); m = r.exempt ? 'Försäljningen är bokförd utan moms' : `Försäljningen är bokförd – utgående moms ${kr(r.vat)} kr`; }); done(path(cid), m); }
export async function adjustAction(cid: number, year: number, fd: FormData) {
  const a = await actor(cid); let m = '';
  await attempt(path(cid), async () => { const r = await bookAdjustment(a, year, form(fd)); m = `Jämkningen är bokförd – avdragsandel ${r.share} %, ej avdragsgill moms ${kr(r.nonDeductible)} kr`; });
  done(path(cid), m);
}
