'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { kr } from '@/lib/format';
import { addContract, addCost, addTrip, addVehicle, invoiceContract, invoiceTrip } from '@/lib/services/bus';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const actor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));
const path = (cid: number) => `/c/${cid}/buss`;
export async function vehicleAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Bussen ${await addVehicle(a, form(fd))} är tillagd`; }); done(path(cid), m); }
export async function tripAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const r = await addTrip(a, form(fd)); m = r.over ? 'Resan är registrerad – föraren arbetade mer än 9 timmar, kontrollera kör- och vilotiderna' : 'Resan är registrerad'; }); done(path(cid), m); }
export async function tripInvoiceAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Resan är fakturerad – ${kr(await invoiceTrip(a, id, form(fd)))} kr inkl. 6 % moms`; }); done(path(cid), m); }
export async function contractAction(cid: number, fd: FormData) { const a = await actor(cid); await attempt(path(cid), async () => { await addContract(a, form(fd)); }); done(path(cid), 'Trafikavtalet är registrerat'); }
export async function contractInvoiceAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Avtalstrafiken är fakturerad – ${kr(await invoiceContract(a, id, form(fd)))} kr exkl. moms efter indexuppräkning`; }); done(path(cid), m); }
export async function costAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Kostnaden på ${kr(await addCost(a, form(fd)))} kr exkl. moms är bokförd på bussen`; }); done(path(cid), m); }
