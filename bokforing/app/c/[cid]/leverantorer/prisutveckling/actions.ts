'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { renegotiate, setInflation } from '@/lib/services/price-trends';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const path = (cid: number) => `/c/${cid}/leverantorer/prisutveckling`;
export async function inflationAction(cid: number, fd: FormData) { const a = userActor(await requireCompany(cid, { perm: 'ledger' })); await attempt(path(cid), () => setInflation(a, form(fd))); done(path(cid), 'Inflationen är sparad'); }
export async function renegotiateAction(cid: number, fd: FormData) { const a = userActor(await requireCompany(cid, { perm: 'ledger' })); await attempt(path(cid), () => renegotiate(a, form(fd))); done(path(cid), 'Omförhandlingen är tillagd i besparingsprogrammet'); }
