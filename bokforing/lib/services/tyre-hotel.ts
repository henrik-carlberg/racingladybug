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
import { ACCOUNTS, KINDS, type Kind, changeLines, changeWindow, earned, needsReplacing, parseTread, recognitionLines, storageInvoiceLines } from '@/lib/tyre-hotel';

const NAMES: Record<number, string> = { [ACCOUNTS.storage]: 'Däckförvaring, 25 % moms', [ACCOUNTS.change]: 'Hjulskiften, 25 % moms', [ACCOUNTS.tyres]: 'Försäljning däck, 25 % moms',
  [ACCOUNTS.prepaid]: 'Förutbetald däckförvaring', [ACCOUNTS.vat25]: 'Utgående moms 25 %', [ACCOUNTS.receivable]: 'Kundfordringar' };
const ensure = async (tx: Tx, companyId: number, lines: { account: number }[]) => { for (const l of lines) if (NAMES[l.account]) await tx`INSERT INTO accounts (company_id, number, name) VALUES (${companyId}, ${l.account}, ${NAMES[l.account]}) ON CONFLICT DO NOTHING`; };
const bankOf = (input: Record<string, unknown>) => { const b = int(input, 'bank_account', 'Bankkonto'); if (b < 1900 || b > 1999) throw new ValidationError('Välj ett bankkonto (19xx)'); return b; };
const amt = (input: Record<string, unknown>, k: string, label: string, required = true) => { const s = str(input, k); if (!s) { if (required) throw new ValidationError(`Ange ${label}`); return 0; } const a = parseAmount(s); if (a == null || a < 0 || (required && a === 0)) throw new ValidationError(`Ogiltigt belopp: ${label}`); return a; };
const past = (input: Record<string, unknown>, k: string, label: string) => { const d = date(input, k, label); if (d > today()) throw new ValidationError('Datum framåt i tiden'); return d; };
const normReg = (s: string) => s.toUpperCase().replace(/[\s-]/g, '');
const treadOf = (input: Record<string, unknown>) => { const t = parseTread(str(input, 'tread_mm')); if (Number.isNaN(t)) throw new ValidationError('Ange mönsterdjupet i millimeter (0–20)'); return t; };

type Set_ = { id: number; regno: string; owner: string; kind: Kind; dims: string; tread_mm: number | null; rack: string; stored_until: string | null; booked: string | null; last_change: string | null };

export async function overview(companyId: number) {
  const t = today(); const w = changeWindow(t);
  const sets = await sql<Set_[]>`SELECT s.id, s.regno, s.owner, s.kind, s.dims, s.tread_mm::float8 AS tread_mm, s.rack,
      (SELECT to_char(max(ends_on),'YYYY-MM-DD') FROM th_storages st WHERE st.set_id = s.id AND st.starts_on <= ${t} AND st.ends_on >= ${t}) AS stored_until,
      (SELECT to_char(min(booked_on),'YYYY-MM-DD') FROM th_changes c WHERE c.set_id = s.id AND c.done_on IS NULL) AS booked,
      (SELECT to_char(max(done_on),'YYYY-MM-DD') FROM th_changes c WHERE c.set_id = s.id) AS last_change
    FROM th_sets s WHERE s.company_id = ${companyId} ORDER BY s.regno, s.kind LIMIT 500`;
  const [p] = await sql<{ prepaid: number; due: number }[]>`SELECT coalesce(sum(net - recognized),0)::float8 AS prepaid, count(*) FILTER (WHERE recognized < net AND starts_on <= ${t})::int AS due
    FROM th_storages WHERE company_id = ${companyId}`;
  return { window: w, prepaid: p.prepaid, due: p.due, sets: sets.map((s) => ({ ...s, replace: needsReplacing(s.kind, s.tread_mm),
    waiting: !!w && s.kind === w.kind && !!s.stored_until && !s.booked && !(s.last_change && s.last_change >= w.from) })) };
}

export async function saveSet(actor: Actor, input: Record<string, unknown>) {
  const regno = normReg(str(input, 'regno', { required: true, label: 'Registreringsnummer', max: 20 })); if (!/^[A-Z0-9]{2,10}$/.test(regno)) throw new ValidationError('Ogiltigt registreringsnummer');
  const owner = str(input, 'owner', { required: true, label: 'Ägare', max: 200 }); const kind = str(input, 'kind') as Kind; if (!(kind in KINDS)) throw new ValidationError('Välj typ av däck');
  const dims = str(input, 'dims', { max: 50 }); const rack = str(input, 'rack', { max: 30 }); const tread = treadOf(input);
  const [r] = await sql<{ id: number }[]>`INSERT INTO th_sets (company_id, regno, owner, kind, dims, tread_mm, rack) VALUES (${actor.companyId}, ${regno}, ${owner}, ${kind}, ${dims}, ${tread}, ${rack})
    ON CONFLICT (company_id, regno, kind) DO UPDATE SET owner = EXCLUDED.owner, dims = EXCLUDED.dims, tread_mm = coalesce(EXCLUDED.tread_mm, th_sets.tread_mm), rack = EXCLUDED.rack RETURNING id`;
  await auditBy(sql, actor, 'save', 'th_set', r.id, { regno, kind });
  return { regno, replace: needsReplacing(kind, tread) };
}

const getSet = async (tx: Tx, companyId: number, id: number) => { const [s] = await tx<{ id: number; regno: string; kind: Kind }[]>`SELECT id, regno, kind FROM th_sets WHERE id = ${id} AND company_id = ${companyId} FOR UPDATE`; if (!s) throw new NotFoundError('Däcksatsen'); return s; };

/** Säsongsförvaring faktureras i förskott och bokas som förutbetald intäkt */
export async function invoiceStorage(actor: Actor, id: number, input: Record<string, unknown>) {
  const from = date(input, 'starts_on', 'Förvaring från'), to = date(input, 'ends_on', 'Förvaring till'); if (to <= from) throw new ValidationError('Slutdatum före startdatum');
  if (Date.parse(to) - Date.parse(from) > 366 * 864e5) throw new ValidationError('En säsong kan vara högst ett år');
  const net = amt(input, 'net', 'priset exklusive moms'); const d = past(input, 'day', 'Fakturadatum');
  return sql.begin(async (tx) => {
    const s = await getSet(tx, actor.companyId, id);
    const [ov] = await tx`SELECT 1 FROM th_storages WHERE set_id = ${id} AND starts_on <= ${to} AND ends_on >= ${from}`;
    if (ov) throw new ConflictError('Däcksatsen har redan förvaring under perioden');
    const r = storageInvoiceLines(net);
    const [ins] = await tx<{ id: number }[]>`INSERT INTO th_storages (company_id, set_id, starts_on, ends_on, net, day) VALUES (${actor.companyId}, ${id}, ${from}, ${to}, ${net}, ${d}) ON CONFLICT DO NOTHING RETURNING id`;
    if (!ins) throw new ConflictError('Förvaringen är redan fakturerad');
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `Däckförvaring ${s.regno} ${from} – ${to}`, lines: fromSigned(r.lines), sourceType: 'tyre_storage', sourceId: ins.id });
    await tx`UPDATE th_storages SET voucher_id = ${v.id} WHERE id = ${ins.id}`;
    await auditBy(tx, actor, 'invoice', 'th_storage', ins.id, { net });
    return r;
  });
}

/** För över förvaringsintäkten fram till datumet (t.ex. vid månadsbokslut) */
export async function recognize(actor: Actor, input: Record<string, unknown>) {
  const d = past(input, 'date', 'Bokföringsdatum');
  return sql.begin(async (tx) => {
    await tx`SELECT pg_advisory_xact_lock(hashtext(${'tyre:' + actor.companyId}))`;
    const rows = await tx<{ id: number; regno: string; net: number; recognized: number; starts_on: string; ends_on: string }[]>`SELECT st.id, s.regno, st.net::float8 AS net, st.recognized::float8 AS recognized,
      to_char(st.starts_on,'YYYY-MM-DD') AS starts_on, to_char(st.ends_on,'YYYY-MM-DD') AS ends_on FROM th_storages st JOIN th_sets s ON s.id = st.set_id
      WHERE st.company_id = ${actor.companyId} AND st.recognized < st.net AND st.starts_on <= ${d} AND st.day <= ${d} ORDER BY st.id FOR UPDATE OF st`;
    let total = 0, n = 0;
    for (const r of rows) {
      const a = earned(r.net, r.starts_on, r.ends_on, d) - r.recognized; if (a <= 0) continue;
      const lines = recognitionLines(a); await ensure(tx, actor.companyId, lines);
      await createVoucher(tx, { actor, date: d, description: `Däckförvaring ${r.regno} t.o.m. ${d}`, lines: fromSigned(lines), sourceType: 'tyre_recognition', sourceId: r.id });
      await tx`UPDATE th_storages SET recognized = recognized + ${a} WHERE id = ${r.id}`;
      total += a; n++;
    }
    if (!n) throw new ConflictError('Det finns ingen förvaringsintäkt att föra över');
    await auditBy(tx, actor, 'recognize', 'th_storage', null, { total, n });
    return { total, n };
  });
}

export async function bookChange(actor: Actor, id: number, input: Record<string, unknown>) {
  const d = date(input, 'booked_on', 'Tid för skifte');
  return sql.begin(async (tx) => {
    const s = await getSet(tx, actor.companyId, id);
    const [open] = await tx`SELECT 1 FROM th_changes WHERE set_id = ${id} AND done_on IS NULL`; if (open) throw new ConflictError('Det finns redan ett bokat skifte');
    const [ins] = await tx<{ id: number }[]>`INSERT INTO th_changes (company_id, set_id, booked_on) VALUES (${actor.companyId}, ${id}, ${d}) RETURNING id`;
    await auditBy(tx, actor, 'book', 'th_change', ins.id, { booked_on: d });
    return s.regno;
  });
}

/** Utfört skifte faktureras; nytt mönsterdjup sparas och nya däck kan säljas samtidigt */
export async function doChange(actor: Actor, id: number, input: Record<string, unknown>) {
  const changeNet = amt(input, 'change_net', 'priset för skiftet'); const tyresNet = amt(input, 'tyres_net', 'nya däck exklusive moms', false);
  const d = past(input, 'day', 'Datum'); const tread = treadOf(input);
  return sql.begin(async (tx) => {
    const s = await getSet(tx, actor.companyId, id);
    const [same] = await tx`SELECT 1 FROM th_changes WHERE set_id = ${id} AND done_on = ${d}`; if (same) throw new ConflictError(`Ett skifte för ${s.regno} är redan fakturerat ${d}`);
    const [c] = await tx<{ id: number }[]>`SELECT id FROM th_changes WHERE set_id = ${id} AND done_on IS NULL ORDER BY id LIMIT 1 FOR UPDATE`;
    const r = changeLines(changeNet, tyresNet);
    const cid = c ? c.id : (await tx<{ id: number }[]>`INSERT INTO th_changes (company_id, set_id, booked_on) VALUES (${actor.companyId}, ${id}, ${d}) RETURNING id`)[0].id;
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `Hjulskifte ${s.regno}${tyresNet ? ' med nya däck' : ''}`, lines: fromSigned(r.lines), sourceType: 'tyre_change', sourceId: cid });
    await tx`UPDATE th_changes SET done_on = ${d}, change_net = ${changeNet}, tyres_net = ${tyresNet}, voucher_id = ${v.id} WHERE id = ${cid}`;
    if (tread != null) await tx`UPDATE th_sets SET tread_mm = coalesce(${tread}, tread_mm) WHERE id = ${id}`;
    await auditBy(tx, actor, 'change', 'th_change', cid, { change_net: changeNet, tyres_net: tyresNet });
    return r;
  });
}

/** Att göra: under skiftesperioden – förvarade satser av säsongens typ som inte har ett bokat eller utfört skifte */
export async function todoCount(companyId: number) {
  const o = await overview(companyId); return o.sets.filter((s) => s.waiting).length;
}
