'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import * as svc from '@/lib/services/agm';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const path = (cid: number, fy: number) => `/c/${cid}/arsstamma?fy=${fy}`;
const actorFor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));

export async function meetingAction(cid: number, fy: number, fd: FormData) {
  const a = await actorFor(cid); await attempt(path(cid, fy), () => svc.setMeeting(a, fy, form(fd))); done(path(cid, fy), 'Årsstämman är planerad');
}
export async function noticeAction(cid: number, fy: number, fd: FormData) {
  const a = await actorFor(cid); await attempt(path(cid, fy), () => svc.markNotice(a, fy, form(fd))); done(path(cid, fy), 'Kallelsen är registrerad');
}
export async function dividendAction(cid: number, fy: number, fd: FormData) {
  const a = await actorFor(cid); await attempt(path(cid, fy), () => svc.bookDividend(a, fy, form(fd))); done(path(cid, fy), 'Den beslutade utdelningen är bokförd');
}
export async function filedAction(cid: number, fy: number, fd: FormData) {
  const a = await actorFor(cid); await attempt(path(cid, fy), () => svc.markFiled(a, fy, form(fd))); done(path(cid, fy), 'Inlämningen är registrerad');
}
