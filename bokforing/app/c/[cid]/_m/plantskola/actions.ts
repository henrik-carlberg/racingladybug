'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { kr } from '@/lib/format';
import { addCost, deliver, order, plant, startLot, waste } from '@/lib/services/nursery';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const actor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));
const path = (cid: number) => `/c/${cid}/plantskola`;
export async function lotAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Partiet ${await startLot(a, form(fd))} är registrerat`; }); done(path(cid), m); }
export async function costAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Kostnaden är bokförd – ${kr(await addCost(a, id, form(fd)))} kr till pågående odling`; }); done(path(cid), m); }
export async function wasteAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Svinnet är bokfört – ${kr(await waste(a, id, form(fd)))} kr`; }); done(path(cid), m); }
export async function orderAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Förbeställningen är registrerad – plantorna i ${await order(a, form(fd))} är reserverade`; }); done(path(cid), m); }
export async function deliverAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Beställningen är levererad – ${kr(await deliver(a, id, form(fd)))} kr att fakturera`; }); done(path(cid), m); }
export async function plantAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const r = await plant(a, form(fd)); m = `Planteringen är fakturerad – kunden betalar ${kr(r.customer)} kr${r.rut ? `, RUT ${kr(r.rut)} kr begärs från Skatteverket` : ''}`; }); done(path(cid), m); }
