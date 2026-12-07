'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { kr } from '@/lib/format';
import { addContract, addMaterial, addVisit, invoiceMonth, rutPaid } from '@/lib/services/cleaning';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const actor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));
const path = (cid: number) => `/c/${cid}/stadning`;
export async function contractAction(cid: number, fd: FormData) { const a = await actor(cid); await attempt(path(cid), () => addContract(a, form(fd))); done(path(cid), 'Städavtalet är tillagt'); }
export async function visitAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); await attempt(path(cid), () => addVisit(a, id, form(fd))); done(path(cid), 'Besöket är registrerat'); }
export async function invoiceAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const r = await invoiceMonth(a, id, form(fd)); m = `Fakturan är bokförd – kunden betalar ${kr(r.customer)} kr${r.rut ? `, RUT ${kr(r.rut)} kr begärs från Skatteverket` : ''}${r.capped ? ' (årets RUT-tak är nått)' : ''}`; }); done(path(cid), m); }
export async function rutPaidAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `RUT ${kr(await rutPaid(a, id, form(fd)))} kr är mottaget från Skatteverket`; }); done(path(cid), m); }
export async function materialAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Städmaterialet är bokfört – ingående moms ${kr(await addMaterial(a, form(fd)))} kr`; }); done(path(cid), m); }
