'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { kr } from '@/lib/format';
import { cost, land, note } from '@/lib/services/fishing';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const actor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));
const path = (cid: number) => `/c/${cid}/fiske`;
export async function landAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const r = await land(a, form(fd)); m = `Landningen av ${String(r.kg).replace('.', ',')} kg ${r.species} är registrerad`; }); done(path(cid), m); }
export async function noteAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const r = await note(a, id, form(fd)); m = `Avräkningsnotan är bokförd – ${kr(r.gross)} kr inkl. moms, ${kr(r.perKg)} kr/kg`; }); done(path(cid), m); }
export async function costAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const r = await cost(a, form(fd)); m = `Kostnaden är bokförd – ${kr(r.net)} kr, ingående moms ${kr(r.vat)} kr`; }); done(path(cid), m); }
