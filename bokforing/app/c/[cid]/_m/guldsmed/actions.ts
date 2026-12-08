'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { kr } from '@/lib/format';
import { collectRepair, purchase, readyRepair, receiveRepair, sell } from '@/lib/services/jeweller';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const actor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));
const path = (cid: number) => `/c/${cid}/guldsmed`;
const g = (n: number) => String(n).replace('.', ',');
export async function receiveAction(cid: number, fd: FormData) { const a = await actor(cid); await attempt(path(cid), async () => { await receiveRepair(a, form(fd)); }); done(path(cid), 'Reparationen är inlämnad'); }
export async function readyAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `${await readyRepair(a, id, form(fd))} är klar att hämta`; }); done(path(cid), m); }
export async function collectAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Reparationen är hämtad – kvar att betala ${kr(await collectRepair(a, id, form(fd)))} kr`; }); done(path(cid), m); }
export async function purchaseAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Inköpet är bokfört – ${g(await purchase(a, form(fd)))} g rent guld`; }); done(path(cid), m); }
export async function sellAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const r = await sell(a, form(fd));
  m = r.kind === 'new' ? `Försäljningen är bokförd – moms ${kr(r.vat)} kr` : r.kind === 'used' ? 'Försäljningen är bokförd – momsen räknas på marginalen under Vinstmarginalbeskattning' : r.kind === 'investment' ? 'Försäljningen är bokförd utan moms (investeringsguld)' : 'Försäljningen är fakturerad utan moms (omvänd skattskyldighet)'; }); done(path(cid), m); }
