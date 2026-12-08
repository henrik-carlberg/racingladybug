'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { kr } from '@/lib/format';
import { addGrade, buy, sell, setIdentity } from '@/lib/services/recycling';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const actor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));
const path = (cid: number) => `/c/${cid}/atervinning`;
export async function gradeAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Sorten ${await addGrade(a, form(fd))} är tillagd`; }); done(path(cid), m); }
export async function buyAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const r = await buy(a, form(fd)); m = `Vågsedeln är bokförd – ${kr(r.net)} kr${r.vat ? `, omvänd moms ${kr(r.vat)} kr` : ''}${r.noId ? '. Säljarens identitet saknas' : ''}`; }); done(path(cid), m); }
export async function identityAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); await attempt(path(cid), async () => { await setIdentity(a, id, form(fd)); }); done(path(cid), 'Säljarens identitet är registrerad'); }
export async function sellAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Försäljningen på ${kr(await sell(a, form(fd)))} kr är fakturerad utan moms (omvänd skattskyldighet)`; }); done(path(cid), m); }
