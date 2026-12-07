'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { kr } from '@/lib/format';
import { addChange, addPhase, createAssignment, finishPhase, invoicePhase, recognize, reportHours } from '@/lib/services/architect';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const actor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));
const path = (cid: number) => `/c/${cid}/arkitekt`;
export async function assignmentAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Uppdraget ${await createAssignment(a, form(fd))} är skapat`; }); done(path(cid), m); }
export async function phaseAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Fasen ${(await addPhase(a, id, form(fd))).toLowerCase()} är tillagd`; }); done(path(cid), m); }
export async function hoursAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const r = await reportHours(a, id, form(fd)); m = r.over ? 'Timmarna är rapporterade – fasen är över timbudgeten' : 'Timmarna är rapporterade'; }); done(path(cid), m); }
export async function changeAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `ÄTA ${kr(await addChange(a, id, form(fd)))} kr är tillagd`; }); done(path(cid), m); }
export async function invoiceAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Fakturan ${kr(await invoicePhase(a, id, form(fd)))} kr är bokförd`; }); done(path(cid), m); }
export async function finishAction(cid: number, id: number) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Fasen ${(await finishPhase(a, id)).toLowerCase()} är avslutad`; }); done(path(cid), m); }
export async function recognizeAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Avräkningen är bokförd: ${kr(await recognize(a, form(fd)))} kr`; }); done(path(cid), m); }
