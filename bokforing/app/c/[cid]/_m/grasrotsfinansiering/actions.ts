'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { kr } from '@/lib/format';
import { addCampaign, markDelivered, settle } from '@/lib/services/crowdfunding';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const path = (cid: number) => `/c/${cid}/grasrotsfinansiering`;
const actor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));
export async function campaignAction(cid: number, fd: FormData) { const a = await actor(cid); await attempt(path(cid), () => addCampaign(a, form(fd))); done(path(cid), 'Kampanjen är tillagd'); }
export async function settleAction(cid: number, id: number, fd: FormData) {
  const a = await actor(cid); let m = '';
  await attempt(path(cid), async () => { const r = await settle(a, id, form(fd)); m = `Utbetalningen ${kr(r.payout)} kr är bokförd${r.kind === 'reward' ? ` – utgående moms ${kr(r.vat)} kr` : ''}`; });
  done(path(cid), m);
}
export async function deliveredAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); await attempt(path(cid), () => markDelivered(a, id, form(fd))); done(path(cid), 'Belöningarna är markerade som levererade'); }
