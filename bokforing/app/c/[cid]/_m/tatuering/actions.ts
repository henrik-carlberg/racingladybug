'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { kr } from '@/lib/format';
import { RISK_LABELS } from '@/lib/chair-rental';
import { addGuest, book, chargeGuests, complete, noShow, sell } from '@/lib/services/tattoo';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const actor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));
const path = (cid: number) => `/c/${cid}/tatuering`;
export async function bookAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const r = await book(a, form(fd)); m = r.deposit ? `Bokningen är sparad och handpenningen på ${kr(r.deposit)} kr är bokförd med moms` : 'Bokningen är sparad'; }); done(path(cid), m); }
export async function completeAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Sessionen är bokförd – kunden betalade ${kr(await complete(a, id, form(fd)))} kr efter avräknad handpenning`; }); done(path(cid), m); }
export async function noShowAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const d = await noShow(a, id, form(fd)); m = d ? `Kunden uteblev – handpenningen på ${kr(d)} kr är intäktsförd` : 'Kunden uteblev – ingen handpenning att behålla'; }); done(path(cid), m); }
export async function saleAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Försäljningen är bokförd, varav moms ${kr(await sell(a, form(fd)))} kr`; }); done(path(cid), m); }
export async function guestAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Gästartisten är tillagd – risk för anställning: ${RISK_LABELS[await addGuest(a, form(fd))]}`; }); done(path(cid), m); }
export async function chargeAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const r = await chargeGuests(a, form(fd)); m = `${r.count} gästartister är debiterade, totalt ${kr(r.total)} kr`; }); done(path(cid), m); }
