import 'server-only';
import { sql } from '@/lib/db';
import { NotFoundError, ValidationError } from '@/lib/errors';
import { auditBy } from '@/lib/server/audit';
import { parseAmount } from '@/lib/money';
import { today } from '@/lib/format';
import { INTEREST_ACCOUNT, due, isConsumer } from '@/lib/late-interest';
import type { Actor } from './actor';
import { saveDraftTx } from './invoices';

type Settings = { reference_rate: number; margin: number; min_amount: number; include_consumers: boolean };
export async function settings(companyId: number): Promise<Settings> {
  const [s] = await sql<Settings[]>`SELECT reference_rate::float8 AS reference_rate, margin::float8 AS margin, min_amount::float8 AS min_amount, include_consumers FROM late_interest_settings WHERE company_id = ${companyId}`;
  return s ?? { reference_rate: 2, margin: 8, min_amount: 10000, include_consumers: false };
}

async function candidates(companyId: number, s: Settings) {
  const t = today(), rate = s.reference_rate + s.margin;
  const rows = await sql<{ id: number; number: number; customer_id: number; customer: string; orgnr: string; vat_number: string; total: number; paid_amount: number; due_date: string; paid_date: string | null; charged_to: string | null }[]>`
    SELECT i.id, i.invoice_number AS number, i.customer_id, c.name AS customer, c.orgnr, c.vat_number, i.total::float8 AS total, i.paid_amount::float8 AS paid_amount,
      to_char(i.due_date,'YYYY-MM-DD') AS due_date, to_char(i.paid_date,'YYYY-MM-DD') AS paid_date,
      (SELECT to_char(MAX(x.to_date),'YYYY-MM-DD') FROM late_interest_charges x WHERE x.invoice_id = i.id AND (x.waived OR x.interest_invoice_id IS NOT NULL)) AS charged_to
    FROM invoices i JOIN customers c ON c.id = i.customer_id AND c.company_id = i.company_id
    WHERE i.company_id = ${companyId} AND i.status IN ('booked', 'paid') AND i.total > 0 AND i.credit_of_id IS NULL AND i.due_date < ${t}
      AND (i.paid_date IS NULL OR i.paid_date > i.due_date)
      AND NOT EXISTS (SELECT 1 FROM late_interest_charges y WHERE y.interest_invoice_id = i.id)
    ORDER BY c.name, i.due_date`;
  return rows.map((r) => {
    const base = r.paid_date ? r.total : r.total - r.paid_amount;
    const d = due({ total: base, dueDate: r.due_date, paidDate: r.paid_date, today: t, chargedTo: r.charged_to, ratePct: rate });
    return { ...r, base, ...d, consumer: isConsumer(r.orgnr ?? '', r.vat_number ?? '') };
  }).filter((r) => r.amount > 0);
}

export async function overview(companyId: number) {
  const s = await settings(companyId);
  const rows = await candidates(companyId, s);
  const by = new Map<number, { id: number; name: string; consumer: boolean; rows: typeof rows; total: number }>();
  for (const r of rows) {
    const e = by.get(r.customer_id) ?? { id: r.customer_id, name: r.customer, consumer: r.consumer, rows: [], total: 0 };
    e.rows.push(r); e.total += r.amount; by.set(r.customer_id, e);
  }
  const customers = [...by.values()].map((c) => ({ ...c, blocked: c.consumer && !s.include_consumers, belowMin: c.total < s.min_amount }));
  const history = await sql<{ id: number; number: number; customer: string; from: string; to: string; amount: number; waived: boolean; interest_invoice_id: number | null }[]>`
    SELECT x.id, i.invoice_number AS number, c.name AS customer, to_char(x.from_date,'YYYY-MM-DD') AS from, to_char(x.to_date,'YYYY-MM-DD') AS to, x.amount::float8 AS amount, x.waived, x.interest_invoice_id
    FROM late_interest_charges x JOIN invoices i ON i.id = x.invoice_id JOIN customers c ON c.id = i.customer_id WHERE x.company_id = ${companyId} ORDER BY x.id DESC LIMIT 50`;
  return { settings: s, rate: s.reference_rate + s.margin, customers, history };
}

/** Räntefaktura till kunden: ett utkast med en rad per sen faktura (ingen moms, konto 8313) */
export async function invoiceCustomer(actor: Actor, customerId: number) {
  const s = await settings(actor.companyId);
  const rows = (await candidates(actor.companyId, s)).filter((r) => r.customer_id === customerId);
  if (!rows.length) throw new NotFoundError('Ränta att fakturera');
  if (rows[0].consumer && !s.include_consumers) throw new ValidationError('Kunden är en privatperson – ränta faktureras inte till konsumenter enligt inställningen');
  const total = rows.reduce((a, r) => a + r.amount, 0);
  if (total < s.min_amount) throw new ValidationError(`Räntan (${(total / 100).toLocaleString('sv-SE')} kr) är lägre än gränsen för räntefakturor`);
  const rate = s.reference_rate + s.margin;
  return sql.begin(async (tx) => {
    await tx`INSERT INTO accounts (company_id, number, name) VALUES (${actor.companyId}, ${INTEREST_ACCOUNT}, 'Ränteintäkter från kortfristiga fordringar') ON CONFLICT DO NOTHING`;
    const draft = await saveDraftTx(tx, actor, null, {
      customer_id: String(customerId), invoice_date: today(),
      lines: rows.map((r) => ({ description: `Dröjsmålsränta ${rate.toLocaleString('sv-SE')} % på faktura ${r.number}, ${r.from} – ${r.to} (${r.days} dagar)`, quantity: 1, unit_price: r.amount, vat_rate: 0, account: INTEREST_ACCOUNT })),
    });
    for (const r of rows) await tx`INSERT INTO late_interest_charges ${tx({ company_id: actor.companyId, invoice_id: r.id, from_date: r.from, to_date: r.to, amount: r.amount, interest_invoice_id: draft.id, created_by: actor.userId })}`;
    await auditBy(tx, actor, 'interest_invoice', 'late_interest', draft.id, { customerId, total });
    return draft.id;
  });
}

/** Efterskänk räntan på en faktura fram till i dag eller betalningsdagen */
export async function waive(actor: Actor, invoiceId: number) {
  const s = await settings(actor.companyId);
  const r = (await candidates(actor.companyId, s)).find((x) => x.id === invoiceId);
  if (!r) throw new NotFoundError('Ränta att efterskänka');
  await sql`INSERT INTO late_interest_charges ${sql({ company_id: actor.companyId, invoice_id: r.id, from_date: r.from, to_date: r.to, amount: r.amount, waived: true, created_by: actor.userId })}`;
  await auditBy(sql, actor, 'waive', 'late_interest', r.id, { amount: r.amount });
}

export async function saveSettings(actor: Actor, input: Record<string, unknown>) {
  const n = (k: string, min: number, max: number) => { const v = Number(String(input[k] ?? '').replace(',', '.')); if (!Number.isFinite(v) || v < min || v > max) throw new ValidationError('Ogiltig räntesats'); return v; };
  const min = parseAmount(String(input.min_amount ?? '').trim() || '0');
  if (min == null || min < 0) throw new ValidationError('Ogiltigt minsta belopp');
  const row = { company_id: actor.companyId, reference_rate: n('reference_rate', -5, 30), margin: n('margin', 0, 50), min_amount: min, include_consumers: input.include_consumers === 'on' };
  await sql`INSERT INTO late_interest_settings ${sql(row)} ON CONFLICT (company_id) DO UPDATE SET reference_rate = EXCLUDED.reference_rate, margin = EXCLUDED.margin, min_amount = EXCLUDED.min_amount, include_consumers = EXCLUDED.include_consumers`;
}
