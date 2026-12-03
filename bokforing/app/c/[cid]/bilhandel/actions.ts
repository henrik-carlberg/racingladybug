'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { kr } from '@/lib/format';
import { addCost, buyCar, sellCar } from '@/lib/services/car-dealer';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const path = (cid: number) => `/c/${cid}/bilhandel`;
const actor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));
export async function buyAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const r = await buyCar(a, form(fd)); m = r.scheme === 'vat' ? `Momsbilen är inköpt – ingående moms ${kr(r.vat)} kr` : 'VMB-bilen är inköpt utan moms'; }); done(path(cid), m); }
export async function costAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); await attempt(path(cid), () => addCost(a, id, form(fd))); done(path(cid), 'Kostnaden är bokförd'); }
export async function sellAction(cid: number, id: number, fd: FormData) {
  const a = await actor(cid); let m = '';
  await attempt(path(cid), async () => { const r = await sellCar(a, id, form(fd)); m = `Bilen är såld – moms ${kr(r.vat)} kr${r.margin != null ? ` på marginalen ${kr(r.margin)} kr` : ''}, resultat ${kr(r.profit)} kr`; });
  done(path(cid), m);
}
