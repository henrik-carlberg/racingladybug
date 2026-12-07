'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { kr } from '@/lib/format';
import { addFilm, addScreening, settle } from '@/lib/services/cinema';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const actor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));
const path = (cid: number) => `/c/${cid}/biograf`;
export async function filmAction(cid: number, fd: FormData) { const a = await actor(cid); await attempt(path(cid), () => addFilm(a, form(fd))); done(path(cid), 'Filmen är tillagd'); }
export async function screeningAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const r = await addScreening(a, id, form(fd)); m = `Föreställningen är bokförd – ${kr(r.total)} kr, varav moms ${kr(r.vat)} kr`; }); done(path(cid), m); }
export async function settleAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const r = await settle(a, id, form(fd)); m = `Filmhyran ${kr(r.rental)} kr plus moms ${kr(r.vat)} kr är bokförd`; }); done(path(cid), m); }
