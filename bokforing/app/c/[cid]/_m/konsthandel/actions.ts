'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { kr } from '@/lib/format';
import { addWork, reportResale, sellWork } from '@/lib/services/art-dealer';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const path = (cid: number) => `/c/${cid}/konsthandel`;
const actor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));
export async function workAction(cid: number, fd: FormData) { const a = await actor(cid); await attempt(path(cid), () => addWork(a, form(fd))); done(path(cid), fd.get('mode') === 'own' ? 'Verket är inköpt och bokfört' : 'Verket är tillagt'); }
export async function sellAction(cid: number, id: number, fd: FormData) {
  const a = await actor(cid); let m = '';
  await attempt(path(cid), async () => { const r = await sellWork(a, id, form(fd)); m = `Försäljningen är bokförd – moms ${kr(r.vat)} kr${r.resaleRight ? `, följerätt ${kr(r.resaleRight)} kr` : ''}${r.artistShare != null ? `, konstnärens del ${kr(r.artistShare)} kr` : ''}`; });
  done(path(cid), m);
}
export async function reportAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Följerätten ${kr(await reportResale(a, id, form(fd)))} kr är redovisad och betald`; }); done(path(cid), m); }
