import 'server-only';
import { sql, type Tx } from '@/lib/db';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors';
import { auditBy } from '@/lib/server/audit';
import { createVoucher } from '@/lib/server/ledger';
import { fromSigned } from '@/lib/ledger-lines';
import { parseAmount } from '@/lib/money';
import { addDays, today } from '@/lib/format';
import { date, int, str } from './input';
import type { Actor } from './actor';
import { ACCOUNTS, KIND_LABELS, STALE_DAYS, advanceLines, finalLines, misclassified, outlayLines, type Kind } from '@/lib/funerals';

const NAMES: Record<number, string> = { [ACCOUNTS.receivable]: 'Kundfordringar', [ACCOUNTS.outlay]: 'Utlägg för dödsbon', [ACCOUNTS.advance]: 'Förskott från kunder', [ACCOUNTS.sales]: 'Försäljning begravningstjänster, 25 % moms', [ACCOUNTS.outVat]: 'Utgående moms 25 %' };
const ensure = async (tx: Tx, companyId: number, lines: { account: number }[]) => { for (const l of lines) if (NAMES[l.account]) await tx`INSERT INTO accounts (company_id, number, name) VALUES (${companyId}, ${l.account}, ${NAMES[l.account]}) ON CONFLICT DO NOTHING`; };
const bankOf = (input: Record<string, unknown>) => { const b = int(input, 'bank_account', 'Bankkonto'); if (b < 1900 || b > 1999) throw new ValidationError('Välj ett bankkonto (19xx)'); return b; };
const money = (input: Record<string, unknown>, k: string, label: string) => { const v = parseAmount(str(input, k)); if (v == null || v <= 0) throw new ValidationError(`Ange ${label}`); return v; };

export async function overview(companyId: number) {
  const [funerals, items, advances] = await Promise.all([
    sql<{ id: number; estate: string; contact: string | null; opened_on: string; closed_on: string | null; final_voucher_id: number | null }[]>`
      SELECT id, estate, contact, to_char(opened_on,'YYYY-MM-DD') AS opened_on, to_char(closed_on,'YYYY-MM-DD') AS closed_on, final_voucher_id FROM funerals WHERE company_id = ${companyId} ORDER BY closed_on DESC NULLS FIRST, opened_on DESC LIMIT 200`,
    sql<{ id: number; funeral_id: number; kind: Kind; description: string; amount: number; added_on: string; voucher_id: number | null }[]>`
      SELECT id, funeral_id, kind, description, amount::float8 AS amount, to_char(added_on,'YYYY-MM-DD') AS added_on, voucher_id FROM funeral_items WHERE company_id = ${companyId} ORDER BY added_on, id`,
    sql<{ funeral_id: number; amount: number }[]>`SELECT funeral_id, sum(amount)::float8 AS amount FROM funeral_advances WHERE company_id = ${companyId} GROUP BY funeral_id`,
  ]);
  const stale = addDays(today(), -STALE_DAYS);
  return funerals.map((f) => {
    const its = items.filter((i) => i.funeral_id === f.id).map((i) => ({ ...i, label: KIND_LABELS[i.kind], misclassified: misclassified(i.kind, i.description) }));
    const services = its.filter((i) => i.kind === 'service').reduce((s, i) => s + i.amount, 0), outlays = its.filter((i) => i.kind === 'outlay').reduce((s, i) => s + i.amount, 0);
    const advance = advances.find((a) => a.funeral_id === f.id)?.amount ?? 0;
    return { ...f, items: its, services, outlays, advance, total: services + outlays, due: services + outlays - advance, stale: !f.closed_on && f.opened_on < stale };
  });
}

export async function open(actor: Actor, input: Record<string, unknown>) {
  const estate = str(input, 'estate', { required: true, label: 'Dödsbo', max: 200 });
  const contact = str(input, 'contact', { label: 'Kontaktperson', max: 200 }) || null;
  const opened = date(input, 'opened_on', 'Datum');
  const [r] = await sql<{ id: number }[]>`INSERT INTO funerals (company_id, estate, contact, opened_on) VALUES (${actor.companyId}, ${estate}, ${contact}, ${opened}) RETURNING id`;
  await auditBy(sql, actor, 'create', 'funeral', r.id, {});
  return r.id;
}

const lockOpen = async (tx: Tx, actor: Actor, id: number) => {
  const [f] = await tx<{ estate: string; opened_on: string; closed_on: string | null }[]>`SELECT estate, to_char(opened_on,'YYYY-MM-DD') AS opened_on, closed_on FROM funerals WHERE id = ${id} AND company_id = ${actor.companyId} FOR UPDATE`;
  if (!f) throw new NotFoundError('Uppdraget');
  if (f.closed_on) throw new ConflictError('Uppdraget är redan slutfakturerat');
  return f;
};

export async function addAdvance(actor: Actor, funeralId: number, input: Record<string, unknown>) {
  const amount = money(input, 'amount', 'förskottet');
  const paid = date(input, 'paid_on', 'Datum');
  const bank = bankOf(input);
  return sql.begin(async (tx) => {
    const f = await lockOpen(tx, actor, funeralId);
    const [r] = await tx<{ id: number }[]>`INSERT INTO funeral_advances (company_id, funeral_id, amount, paid_on) VALUES (${actor.companyId}, ${funeralId}, ${amount}, ${paid}) RETURNING id`;
    const l = advanceLines(amount, bank);
    await ensure(tx, actor.companyId, l);
    const v = await createVoucher(tx, { actor, date: paid, description: `Förskott från ${f.estate}`, lines: fromSigned(l), sourceType: 'funeral_advance', sourceId: r.id });
    await tx`UPDATE funeral_advances SET voucher_id = ${v.id} WHERE id = ${r.id}`;
    await auditBy(tx, actor, 'advance', 'funeral', funeralId, { amount });
    return amount;
  });
}

/** Utlägg bokförs direkt som fordran på dödsboet; egna tjänster faktureras först vid slutfakturan */
export async function addItem(actor: Actor, funeralId: number, input: Record<string, unknown>) {
  const kind = str(input, 'kind') as Kind;
  if (!['service', 'outlay'].includes(kind)) throw new ValidationError('Välj typ');
  const description = str(input, 'description', { required: true, label: 'Beskrivning', max: 200 });
  const amount = money(input, 'amount', 'beloppet');
  const added = date(input, 'added_on', 'Datum');
  const bank = kind === 'outlay' ? bankOf(input) : 0;
  return sql.begin(async (tx) => {
    const f = await lockOpen(tx, actor, funeralId);
    const [r] = await tx<{ id: number }[]>`INSERT INTO funeral_items (company_id, funeral_id, kind, description, amount, added_on) VALUES (${actor.companyId}, ${funeralId}, ${kind}, ${description}, ${amount}, ${added}) RETURNING id`;
    if (kind === 'outlay') {
      const l = outlayLines(amount, bank);
      await ensure(tx, actor.companyId, l);
      const v = await createVoucher(tx, { actor, date: added, description: `Utlägg för ${f.estate}: ${description}`, lines: fromSigned(l), sourceType: 'funeral_item', sourceId: r.id });
      await tx`UPDATE funeral_items SET voucher_id = ${v.id} WHERE id = ${r.id}`;
    }
    await auditBy(tx, actor, 'create', 'funeral_item', r.id, { kind, amount });
    return misclassified(kind, description);
  });
}

export async function close(actor: Actor, funeralId: number, input: Record<string, unknown>) {
  const d = date(input, 'date', 'Fakturadatum');
  return sql.begin(async (tx) => {
    const f = await lockOpen(tx, actor, funeralId);
    if (d < f.opened_on) throw new ValidationError('Fakturadatum före uppdragets start');
    const [s] = await tx<{ services: number; outlays: number; n: number }[]>`SELECT COALESCE(sum(amount) FILTER (WHERE kind = 'service'), 0)::float8 AS services, COALESCE(sum(amount) FILTER (WHERE kind = 'outlay'), 0)::float8 AS outlays, count(*)::int AS n
      FROM funeral_items WHERE funeral_id = ${funeralId}`;
    if (!s.n) throw new ValidationError('Lägg till tjänster eller utlägg först');
    const [last] = await tx<{ d: string | null }[]>`SELECT to_char(GREATEST((SELECT max(added_on) FROM funeral_items WHERE funeral_id = ${funeralId}), (SELECT max(paid_on) FROM funeral_advances WHERE funeral_id = ${funeralId})),'YYYY-MM-DD') AS d`;
    if (last.d && d < last.d) throw new ValidationError(`Fakturadatum före sista posten (${last.d})`);
    const [a] = await tx<{ amount: number }[]>`SELECT COALESCE(sum(amount), 0)::float8 AS amount FROM funeral_advances WHERE funeral_id = ${funeralId}`;
    let r;
    try { r = finalLines({ services: s.services, outlays: s.outlays, advance: a.amount }); } catch { throw new ValidationError('Förskottet överstiger fakturan – betala tillbaka mellanskillnaden först'); }
    await ensure(tx, actor.companyId, r.lines);
    const v = await createVoucher(tx, { actor, date: d, description: `Slutfaktura ${f.estate}`, lines: fromSigned(r.lines), sourceType: 'funeral', sourceId: funeralId });
    await tx`UPDATE funerals SET closed_on = ${d}, advance = ${a.amount}, final_voucher_id = ${v.id} WHERE id = ${funeralId}`;
    await auditBy(tx, actor, 'close', 'funeral', funeralId, { total: r.total, due: r.due });
    return { total: r.total, due: r.due, vat: r.vat };
  });
}

/** Att göra: uppdrag som varit öppna längre än 60 dagar */
export async function todoCount(companyId: number) {
  const [r] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM funerals WHERE company_id = ${companyId} AND closed_on IS NULL AND opened_on < ${addDays(today(), -STALE_DAYS)}`;
  return r.n;
}
