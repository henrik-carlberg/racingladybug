'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { kr } from '@/lib/format';
import { addClient, addExtra, reportMonth } from '@/lib/services/home-care';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const path = (cid: number) => `/c/${cid}/hemtjanst`;
const actor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));
const h = (n: number) => String(n).replace('.', ',');
export async function clientAction(cid: number, fd: FormData) { const a = await actor(cid); await attempt(path(cid), () => addClient(a, form(fd))); done(path(cid), 'Brukaren är tillagd'); }
export async function monthAction(cid: number, clientId: number, fd: FormData) {
  const a = await actor(cid); let m = '';
  await attempt(path(cid), async () => { const r = await reportMonth(a, clientId, form(fd)); m = `Utförd tid är fakturerad kommunen: ${kr(r.amount)} kr${r.over ? ` – ${h(r.over)} h över beviljad tid ersätts inte` : ''}`; });
  done(path(cid), m);
}
export async function extraAction(cid: number, fd: FormData) {
  const a = await actor(cid); let m = '';
  await attempt(path(cid), async () => { const r = await addExtra(a, Number(fd.get('client_id')), form(fd)); m = `Tilläggstjänsten är bokförd – moms ${kr(r.vat)} kr${r.rut ? `, RUT ${kr(r.rut)} kr begärs från Skatteverket` : ''}${r.capped ? ' (taket för RUT är nått)' : ''}`; });
  done(path(cid), m);
}
