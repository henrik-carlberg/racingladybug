'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { kr } from '@/lib/format';
import { addLottery, addRegistration, markLotteryReported, saveYear } from '@/lib/services/fundraising';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const path = (cid: number) => `/c/${cid}/forening/insamling`;
const actor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));
export async function yearAction(cid: number, fd: FormData) {
  const a = await actor(cid); let m = '';
  await attempt(path(cid), async () => { const r = await saveYear(a, form(fd)); m = `Året är sparat – ${r.purposePct} % till ändamålet, ${r.costPct} % kostnader${r.ok ? '' : ' (utanför kraven för 90-konto)'}`; });
  done(path(cid), m);
}
export async function regAction(cid: number, fd: FormData) { const a = await actor(cid); await attempt(path(cid), () => addRegistration(a, form(fd))); done(path(cid), 'Registreringen är sparad'); }
export async function lotteryAction(cid: number, fd: FormData) {
  const a = await actor(cid); let m = '';
  await attempt(path(cid), async () => { const r = await addLottery(a, form(fd)); m = `Lotteriet är registrerat – vinstvärde ${String(r.prizePct).replace('.', ',')} %, kvar att sälja under registreringen ${kr(r.left)} kr`; });
  done(path(cid), m);
}
export async function lotteryReportedAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); await attempt(path(cid), () => markLotteryReported(a, id, form(fd))); done(path(cid), 'Lotteriet är redovisat till kontrollanten'); }
