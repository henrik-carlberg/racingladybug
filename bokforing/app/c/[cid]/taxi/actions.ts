'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { kr } from '@/lib/format';
import { addShift, addVehicle, commissionToRun, saveReport } from '@/lib/services/taxi';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const path = (cid: number, month?: string) => `/c/${cid}/taxi${month ? `?month=${month}` : ''}`;
const actor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));
const payroll = async (cid: number) => { const s = await requireCompany(cid, { perm: 'payroll' }); await requireCompany(cid, { perm: 'ledger' }); return userActor(s); };
export async function vehicleAction(cid: number, fd: FormData) { const a = await actor(cid); await attempt(path(cid), () => addVehicle(a, form(fd))); done(path(cid), 'Bilen är tillagd'); }
export async function shiftAction(cid: number, fd: FormData) {
  const a = await actor(cid); const f = form(fd); const month = String(f.driven_on ?? '').slice(0, 7); let m = '';
  await attempt(path(cid, month), async () => { const r = await addShift(a, f); m = `Körpasset är bokfört – ${kr(r.gross)} kr varav moms 6 % ${kr(r.vat)} kr`; });
  done(path(cid, month), m);
}
export async function reportAction(cid: number, month: string, vehicleId: number, fd: FormData) { const a = await actor(cid); await attempt(path(cid, month), () => saveReport(a, vehicleId, month, form(fd))); done(path(cid, month), 'Redovisningscentralens rapport är sparad'); }
export async function commissionAction(cid: number, month: string, employeeId: number, fd: FormData) {
  const a = await payroll(cid); let m = '';
  await attempt(path(cid, month), async () => { const n = await commissionToRun(a, employeeId, month, form(fd)); m = `Provision ${kr(n)} kr är lagd på lönen`; });
  done(path(cid, month), m);
}
