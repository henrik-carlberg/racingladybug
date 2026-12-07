'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { kr } from '@/lib/format';
import { bookDay, invoice, registerReturn, review } from '@/lib/services/bookstore';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const actor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));
const path = (cid: number) => `/c/${cid}/bokhandel`;
export async function dayAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Dagskassan är bokförd – moms ${kr(await bookDay(a, form(fd)))} kr`; }); done(path(cid), m); }
export async function invoiceAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const r = await invoice(a, form(fd)); m = `Fakturan är bokförd – moms ${kr(r.vat)} kr, returreserv ${kr(r.reserve)} kr`; }); done(path(cid), m); }
export async function returnAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const r = await registerReturn(a, id, form(fd)); m = `Returen är krediterad – ${kr(r.fromReserve)} kr från reserven${r.excess ? `, ${kr(r.excess)} kr utöver reserven` : ''}`; }); done(path(cid), m); }
export async function reviewAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const r = await review(a, form(fd)); m = `Kvartalet är avstämt – ${kr(r.released)} kr reserv upplöst för ${r.closed} fakturor`; }); done(path(cid), m); }
