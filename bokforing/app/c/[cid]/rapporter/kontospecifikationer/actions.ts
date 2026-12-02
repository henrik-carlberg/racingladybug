'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import * as svc from '@/lib/services/account-specs';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const path = (cid: number, p: string, a?: number) => `/c/${cid}/rapporter/kontospecifikationer?period=${encodeURIComponent(p)}${a ? `&konto=${a}` : ''}`;
const actorFor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));

export async function requiredAction(cid: number, period: string, account: number, on: boolean) {
  const a = await actorFor(cid); await attempt(path(cid, period), () => svc.setRequired(a, account, on)); done(path(cid, period), on ? 'Kontot ska specificeras varje månad' : 'Kontot är borttaget från listan');
}
export async function linesAction(cid: number, period: string, account: number, fd: FormData) {
  const a = await actorFor(cid); await attempt(path(cid, period, account), () => svc.saveLines(a, account, period, form(fd))); done(path(cid, period, account), 'Specifikationen är sparad');
}
export async function copyAction(cid: number, period: string, account: number) {
  const a = await actorFor(cid); await attempt(path(cid, period, account), () => svc.copyPrevious(a, account, period)); done(path(cid, period, account), 'Förra månadens specifikation är kopierad');
}
export async function prepareAction(cid: number, period: string, account: number) {
  const a = await actorFor(cid); await attempt(path(cid, period, account), () => svc.prepare(a, account, period)); done(path(cid, period, account), 'Specifikationen är upprättad');
}
export async function reviewAction(cid: number, period: string, account: number) {
  const a = await actorFor(cid); await attempt(path(cid, period, account), () => svc.review(a, account, period)); done(path(cid, period, account), 'Specifikationen är granskad');
}
