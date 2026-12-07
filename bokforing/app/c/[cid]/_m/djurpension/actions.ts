'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { kr } from '@/lib/format';
import { addPet, book, cancel, checkIn, checkOut, invoiceMonth, sellCard, updateVaccination, useCard } from '@/lib/services/pet-boarding';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const actor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));
const path = (cid: number) => `/c/${cid}/djurpension`;
export async function petAction(cid: number, fd: FormData) { const a = await actor(cid); await attempt(path(cid), () => addPet(a, form(fd))); done(path(cid), 'Djuret är tillagt'); }
export async function vaccAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); await attempt(path(cid), () => updateVaccination(a, id, form(fd))); done(path(cid), 'Vaccinationsintyget är uppdaterat'); }
export async function bookAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const r = await book(a, id, form(fd)); m = `Vistelsen är bokad – ${kr(r.total)} kr${r.vaccOk ? '' : ' (vaccinationsintyg saknas)'}`; }); done(path(cid), m); }
export async function checkInAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); await attempt(path(cid), () => checkIn(a, id, form(fd))); done(path(cid), 'Djuret är incheckat'); }
export async function checkOutAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const r = await checkOut(a, id, form(fd)); m = `${r.nights} nätter är betalda – ${kr(r.gross)} kr, moms ${kr(r.vat)} kr`; }); done(path(cid), m); }
export async function cancelAction(cid: number, id: number) { const a = await actor(cid); await attempt(path(cid), () => cancel(a, id)); done(path(cid), 'Vistelsen är avbokad'); }
export async function cardAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Klippkortet är sålt – moms ${kr(await sellCard(a, id, form(fd)))} kr`; }); done(path(cid), m); }
export async function useAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Dagisdagen är registrerad – ${kr(await useCard(a, id, form(fd)))} kr intäktsfört`; }); done(path(cid), m); }
export async function invoiceAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Abonnemanget är fakturerat – ${kr(await invoiceMonth(a, id, form(fd)))} kr inkl. moms`; }); done(path(cid), m); }
