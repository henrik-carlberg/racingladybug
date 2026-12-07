'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { kr } from '@/lib/format';
import { addInterpreter, addJob, checkFTax, invoiceJob } from '@/lib/services/interpreting';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const actor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));
const path = (cid: number) => `/c/${cid}/tolk`;
export async function interpreterAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = (await addInterpreter(a, form(fd))) ? 'Tolken är tillagd. OBS: kontrollera F-skatten innan tolken får uppdrag' : 'Tolken är tillagd'; }); done(path(cid), m); }
export async function fTaxAction(cid: number, id: number) { const a = await actor(cid); await attempt(path(cid), () => checkFTax(a, id)); done(path(cid), 'F-skatten är markerad som kontrollerad i dag'); }
export async function jobAction(cid: number, fd: FormData) {
  const a = await actor(cid); let m = '';
  await attempt(path(cid), async () => { const r = await addJob(a, form(fd)); m = `Uppdraget är registrerat – pris ${kr(r.net)} kr, täckningsbidrag ${kr(r.tb)} kr${r.fTaxOk ? '' : '. OBS: tolkens F-skatt är inte kontrollerad – dra skatt och betala arbetsgivaravgifter om den saknas'}`; });
  done(path(cid), m);
}
export async function invoiceAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const r = await invoiceJob(a, id, form(fd)); m = `Uppdraget är fakturerat – ${kr(r.net)} kr plus moms ${kr(r.vat)} kr`; }); done(path(cid), m); }
