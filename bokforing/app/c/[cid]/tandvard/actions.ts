'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { kr } from '@/lib/format';
import { addSub, addTreatment, fkPaid, recognizeSub } from '@/lib/services/dental';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const actor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));
const path = (cid: number) => `/c/${cid}/tandvard`;
export async function treatmentAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Behandlingen är bokförd – patienten betalar ${kr(await addTreatment(a, form(fd)))} kr`; }); done(path(cid), m); }
export async function fkPaidAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Tandvårdsstödet ${kr(await fkPaid(a, id, form(fd)))} kr är mottaget`; }); done(path(cid), m); }
export async function subAction(cid: number, fd: FormData) { const a = await actor(cid); await attempt(path(cid), () => addSub(a, form(fd))); done(path(cid), 'Frisktandvårdsavtalet är bokfört som förskott'); }
export async function recognizeAction(cid: number, id: number) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `${kr(await recognizeSub(a, id))} kr är intäktsfört`; }); done(path(cid), m); }
