'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { kr } from '@/lib/format';
import { receive, report, sellPart, sellScrap } from '@/lib/services/scrapyard';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const actor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));
const path = (cid: number) => `/c/${cid}/bilskrot`;
export async function receiveAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const r = await receive(a, form(fd)); m = `${r.regno} är mottagen${r.vat ? ` – ingående moms ${kr(r.vat)} kr` : ''}`; }); done(path(cid), m); }
export async function reportAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `${await report(a, id, form(fd))} är anmäld som skrotad`; }); done(path(cid), m); }
export async function scrapAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Skrotet är fakturerat – ${kr(await sellScrap(a, form(fd)))} kr utan moms (omvänd skattskyldighet)`; }); done(path(cid), m); }
export async function partAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Delen är såld – moms ${kr(await sellPart(a, form(fd)))} kr`; }); done(path(cid), m); }
