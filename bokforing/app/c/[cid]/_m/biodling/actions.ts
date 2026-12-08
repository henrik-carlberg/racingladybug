'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { kr } from '@/lib/format';
import { addHive, cost, harvest, sale } from '@/lib/services/apiary';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const actor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));
const path = (cid: number) => `/c/${cid}/biodling`;
export async function hiveAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Samhället ${await addHive(a, form(fd))} är tillagt`; }); done(path(cid), m); }
export async function harvestAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const r = await harvest(a, form(fd)); m = `Skörden på ${String(r.kg).replace('.', ',')} kg från ${r.name} är registrerad`; }); done(path(cid), m); }
export async function costAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const r = await cost(a, form(fd)); m = `Kostnaden är bokförd – ${kr(r.net)} kr exkl. moms, ingående moms ${kr(r.vat)} kr`; }); done(path(cid), m); }
export async function saleAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const r = await sale(a, form(fd)); m = `Försäljningen på ${kr(r.total)} kr är bokförd – moms 12 % ${kr(r.vat12)} kr och 25 % ${kr(r.vat25)} kr`; }); done(path(cid), m); }
