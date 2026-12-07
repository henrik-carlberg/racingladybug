'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { kr } from '@/lib/format';
import { addAd, addEpisode, addFreelancer, checkFtax, payFee, publish } from '@/lib/services/media';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const actor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));
const path = (cid: number) => `/c/${cid}/media`;
export async function adAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Annonsen är fakturerad – ${kr(await addAd(a, form(fd)))} kr`; }); done(path(cid), m); }
export async function episodeAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Sponsringen är fakturerad – ${kr(await addEpisode(a, form(fd)))} kr, intäktsförs när avsnittet publiceras`; }); done(path(cid), m); }
export async function publishAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const r = await publish(a, id, form(fd)); m = `${r.title} är publicerat – ${kr(r.net)} kr är intäktsfört`; }); done(path(cid), m); }
export async function freelancerAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = (await addFreelancer(a, form(fd))) ? 'Frilansaren är tillagd med kontrollerad F-skatt' : 'Frilansaren är tillagd – F-skatt saknas, arvoden kan inte betalas som faktura'; }); done(path(cid), m); }
export async function ftaxAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = (await checkFtax(a, id, form(fd))) ? 'F-skatten är kontrollerad' : 'F-skatt saknas'; }); done(path(cid), m); }
export async function feeAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Arvodet på ${kr(await payFee(a, id, form(fd)))} kr är bokfört`; }); done(path(cid), m); }
