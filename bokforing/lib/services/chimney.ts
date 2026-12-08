import 'server-only';
import { sql, type Tx } from '@/lib/db';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors';
import { auditBy } from '@/lib/server/audit';
import { createVoucher } from '@/lib/server/ledger';
import { fromSigned } from '@/lib/ledger-lines';
import { parseAmount } from '@/lib/money';
import { addDays, today } from '@/lib/format';
import type { Actor } from './actor';
import { date, int, str } from './input';
import { maskPnr, normPnr, validPnr } from '@/lib/cleaning';
import { lockBuyer, reductionUsed, rotRemaining } from './reduction-usage';
import { ACCOUNTS, INTERVALS, JOBS, feeLines, nextDue, overdue, repairLines, type Job } from '@/lib/chimney';

const NAMES: Record<number, string> = { [ACCOUNTS.sweep]: 'Sotning enligt taxa, 25 % moms', [ACCOUNTS.inspection]: 'Brandskyddskontroll, 25 % moms', [ACCOUNTS.labour]: 'Reparationer skorsten, arbete, 25 % moms',
  [ACCOUNTS.material]: 'Reparationer skorsten, material, 25 % moms', [ACCOUNTS.rot]: 'Fordran Skatteverket ROT/RUT', [ACCOUNTS.vat25]: 'Utgående moms 25 %', [ACCOUNTS.receivable]: 'Kundfordringar' };
const ensure = async (tx: Tx, companyId: number, lines: { account: number }[]) => { for (const l of lines) if (NAMES[l.account]) await tx`INSERT INTO accounts (company_id, number, name) VALUES (${companyId}, ${l.account}, ${NAMES[l.account]}) ON CONFLICT DO NOTHING`; };
const amt = (input: Record<string, unknown>, k: string, label: string, required = true) => { const s = str(input, k); if (!s) { if (required) throw new ValidationError(`Ange ${label}`); return 0; } const a = parseAmount(s); if (a == null || a < 0 || (required && a === 0)) throw new ValidationError(`Ogiltigt belopp: ${label}`); return a; };
const past = (input: Record<string, unknown>, k: string, label: string) => { const d = date(input, k, label); if (d > today()) throw new ValidationError('Datum framåt i tiden'); return d; };

type Prop = { id: number; owner: string; address: string; kind: 'private' | 'company'; pnr: string | null; interval_years: number; last_inspection: string | null };
const P = sql`id, owner, address, kind, pnr, interval_years, to_char(last_inspection,'YYYY-MM-DD') AS last_inspection`;

export async function overview(companyId: number) {
  const t = today();
  const [props, jobs] = await Promise.all([
    sql<Prop[]>`SELECT ${P} FROM ch_properties WHERE company_id = ${companyId} ORDER BY address LIMIT 500`,
    sql<{ id: number; property_id: number; kind: Job; day: string; net: number; vat: number; rot: number }[]>`SELECT id, property_id, kind, to_char(day,'YYYY-MM-DD') AS day, net::float8 AS net, vat::float8 AS vat, rot::float8 AS rot
      FROM ch_jobs WHERE company_id = ${companyId} ORDER BY day DESC, id DESC LIMIT 50`,
  ]);
  const addr = new Map(props.map((p) => [p.id, p.address]));
  return {
    properties: props.map((p) => ({ ...p, pnr: p.pnr ? maskPnr(p.pnr) : null, due: nextDue(p.last_inspection, p.interval_years), overdue: overdue(p.last_inspection, p.interval_years, t) }))
      .sort((a, b) => Number(b.overdue) - Number(a.overdue) || (a.due ?? '').localeCompare(b.due ?? '')),
    jobs: jobs.map((j) => ({ ...j, address: addr.get(j.property_id) ?? '' })),
  };
}

export async function addProperty(actor: Actor, input: Record<string, unknown>) {
  const owner = str(input, 'owner', { required: true, label: 'Ägare', max: 200 }); const address = str(input, 'address', { required: true, label: 'Adress', max: 200 });
  const kind = str(input, 'kind'); if (kind !== 'private' && kind !== 'company') throw new ValidationError('Välj privatperson eller företag');
  const pnr = normPnr(str(input, 'pnr', { max: 20 })) || null;
  if (kind === 'private' && (!pnr || !validPnr(pnr))) throw new ValidationError('Ange ägarens personnummer med tolv siffror (ÅÅÅÅMMDDNNNN) – det behövs för ROT');
  const years = int(input, 'interval_years', 'Frist'); if (!(INTERVALS as readonly number[]).includes(years)) throw new ValidationError('Fristen ska vara 2, 4 eller 8 år');
  const last = date(input, 'last_inspection', 'Senaste kontroll', false) || null; if (last && last > today()) throw new ValidationError('Datum framåt i tiden');
  const r = await sql<{ id: number }[]>`INSERT INTO ch_properties (company_id, owner, address, kind, pnr, interval_years, last_inspection)
    VALUES (${actor.companyId}, ${owner}, ${address}, ${kind}, ${kind === 'private' ? pnr : null}, ${years}, ${last}) ON CONFLICT (company_id, address) DO NOTHING RETURNING id`;
  if (!r.length) throw new ConflictError('Adressen finns redan');
  await auditBy(sql, actor, 'create', 'ch_property', r[0].id, { kind, years });
  return { address, due: nextDue(last, years) };
}

/** Utfört arbete faktureras: sotning, brandskyddskontroll (uppdaterar senaste kontroll) eller reparation med ROT */
export async function job(actor: Actor, id: number, input: Record<string, unknown>) {
  const kind = str(input, 'kind') as Job; if (!(kind in JOBS)) throw new ValidationError('Välj typ av arbete');
  const d = past(input, 'day', 'Datum');
  const fee = kind === 'repair' ? 0 : amt(input, 'fee', 'avgiften enligt taxan exklusive moms');
  const labour = kind === 'repair' ? amt(input, 'labour', 'arbetskostnaden exklusive moms') : 0, material = kind === 'repair' ? amt(input, 'material', 'material', false) : 0;
  return sql.begin(async (tx) => {
    const [p] = await tx<Prop[]>`SELECT ${P} FROM ch_properties WHERE id = ${id} AND company_id = ${actor.companyId} FOR UPDATE`;
    if (!p) throw new NotFoundError('Objektet');
    let r;
    if (kind === 'repair') {
      let cap = 0;
      if (p.kind === 'private' && p.pnr) { await lockBuyer(tx, actor.companyId, p.pnr); cap = rotRemaining(await reductionUsed(tx, actor.companyId, p.pnr, d.slice(0, 4))); }
      r = repairLines(labour, material, p.kind === 'private', cap);
    } else r = feeLines(kind, fee);
    const [ins] = await tx<{ id: number }[]>`INSERT INTO ch_jobs (company_id, property_id, kind, day, net, vat, rot) VALUES (${actor.companyId}, ${id}, ${kind}, ${d}, ${r.net}, ${r.vat}, ${r.rot}) RETURNING id`;
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `${JOBS[kind]}: ${p.address} (${p.owner})${r.rot ? ' med ROT-avdrag' : ''}`, lines: fromSigned(r.lines), sourceType: 'chimney_job', sourceId: ins.id });
    await tx`UPDATE ch_jobs SET voucher_id = ${v.id} WHERE id = ${ins.id}`;
    if (kind === 'inspection' && (!p.last_inspection || d > p.last_inspection)) await tx`UPDATE ch_properties SET last_inspection = ${d} WHERE id = ${id}`;
    await auditBy(tx, actor, 'job', 'ch_property', id, { kind, net: r.net, rot: r.rot });
    return { gross: r.gross, rot: r.rot, due: kind === 'inspection' ? nextDue(d, p.interval_years) : null };
  });
}

/** Att göra: objekt där brandskyddskontrollen är försenad eller aldrig gjord */
export async function todoCount(companyId: number) {
  const t = today();
  const rows = await sql<{ last: string | null; years: number }[]>`SELECT to_char(last_inspection,'YYYY-MM-DD') AS last, interval_years AS years FROM ch_properties WHERE company_id = ${companyId}`;
  return rows.filter((r) => overdue(r.last, r.years, t)).length;
}
