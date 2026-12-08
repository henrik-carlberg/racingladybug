'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { kr } from '@/lib/format';
import { addProperty, job } from '@/lib/services/chimney';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const actor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));
const path = (cid: number) => `/c/${cid}/sotning`;
export async function propertyAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const r = await addProperty(a, form(fd)); m = `${r.address} är tillagd${r.due ? ` – nästa brandskyddskontroll senast ${r.due}` : ' – brandskyddskontroll saknas'}`; }); done(path(cid), m); }
export async function jobAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const r = await job(a, id, form(fd)); m = `Arbetet är fakturerat – ${kr(r.gross)} kr${r.rot ? `, ROT-avdrag ${kr(r.rot)} kr` : ''}${r.due ? `, nästa kontroll senast ${r.due}` : ''}`; }); done(path(cid), m); }
