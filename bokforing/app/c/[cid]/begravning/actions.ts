'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { kr } from '@/lib/format';
import { addAdvance, addItem, close, open } from '@/lib/services/funerals';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const path = (cid: number) => `/c/${cid}/begravning`;
const actor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));
export async function openAction(cid: number, fd: FormData) { const a = await actor(cid); await attempt(path(cid), () => open(a, form(fd))); done(path(cid), 'Uppdraget är upplagt'); }
export async function advanceAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Förskottet ${kr(await addAdvance(a, id, form(fd)))} kr är bokfört`; }); done(path(cid), m); }
export async function itemAction(cid: number, id: number, fd: FormData) {
  const a = await actor(cid); let m = '';
  const outlay = fd.get('kind') === 'outlay';
  await attempt(path(cid), async () => { const warn = await addItem(a, id, form(fd)); m = (outlay ? 'Utlägget är bokfört som fordran på dödsboet' : 'Tjänsten är tillagd och faktureras i slutfakturan') + (warn ? `. OBS: kontrollera klassningen – posten ser ut som ${outlay ? 'en egen tjänst' : 'ett utlägg'}` : ''); });
  done(path(cid), m);
}
export async function closeAction(cid: number, id: number, fd: FormData) {
  const a = await actor(cid); let m = '';
  await attempt(path(cid), async () => { const r = await close(a, id, form(fd)); m = `Slutfakturan ${kr(r.total)} kr är bokförd – moms ${kr(r.vat)} kr, att betala ${kr(r.due)} kr`; });
  done(path(cid), m);
}
