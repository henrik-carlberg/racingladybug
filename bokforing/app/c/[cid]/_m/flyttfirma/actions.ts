'use server';
import { requireCompany } from '@/lib/server/auth';
import { userActor } from '@/lib/services/actor';
import { attempt, done } from '@/lib/server/action';
import { kr } from '@/lib/format';
import { addStorage, createJob, endStorage, invoiceJob, invoiceStorage, reserveDamage, settleDamage, storagePaid } from '@/lib/services/moving';

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === 'string'));
const actor = async (cid: number) => userActor(await requireCompany(cid, { perm: 'ledger' }));
const path = (cid: number) => `/c/${cid}/flyttfirma`;
export async function jobAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Flyttuppdraget är registrerat som nummer ${await createJob(a, form(fd))}`; }); done(path(cid), m); }
export async function invoiceAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const r = await invoiceJob(a, id, form(fd)); m = `Flytten är fakturerad – ${kr(r.gross)} kr${r.rut ? `, varav RUT ${kr(r.rut)} kr från Skatteverket och ${kr(r.toPay)} kr att betala för kunden` : ''}`; }); done(path(cid), m); }
export async function storageAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { await addStorage(a, form(fd)); m = 'Magasineringen är registrerad'; }); done(path(cid), m); }
export async function endStorageAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); await attempt(path(cid), async () => { await endStorage(a, id, form(fd)); }); done(path(cid), 'Magasineringen är avslutad'); }
export async function storageInvoiceAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const r = await invoiceStorage(a, form(fd)); m = `${r.count} magasineringsfakturor på totalt ${kr(r.sum)} kr är skapade`; }); done(path(cid), m); }
export async function storagePaidAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Betalningen på ${kr(await storagePaid(a, id, form(fd)))} kr är bokförd`; }); done(path(cid), m); }
export async function damageAction(cid: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { m = `Avsättningen för flyttskadan på ${kr(await reserveDamage(a, form(fd)))} kr är bokförd`; }); done(path(cid), m); }
export async function settleAction(cid: number, id: number, fd: FormData) { const a = await actor(cid); let m = ''; await attempt(path(cid), async () => { const d = await settleDamage(a, id, form(fd)); m = `Skadan är reglerad – ${d > 0 ? `ytterligare kostnad ${kr(d)} kr` : d < 0 ? `kostnaden minskar med ${kr(-d)} kr` : 'ingen resultateffekt utöver avsättningen'}`; }); done(path(cid), m); }
