import 'server-only';
import { sql, type Tx } from '@/lib/db';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors';
import { auditBy } from '@/lib/server/audit';
import { createVoucher } from '@/lib/server/ledger';
import { fromSigned } from '@/lib/ledger-lines';
import { parseAmount } from '@/lib/money';
import { today } from '@/lib/format';
import { bool, date, int, optInt, str } from './input';
import type { Actor } from './actor';
import { ACCOUNTS, CATEGORY_LABELS, exempt, saleLines, suspicious, yearAdjustment, type Category } from '@/lib/healthcare';

const NAMES: Record<number, string> = { [ACCOUNTS.exempt]: 'Försäljning momsfri vård (patientavgifter)', [ACCOUNTS.region]: 'Ersättning från regionen (momsfri)', [ACCOUNTS.taxable]: 'Försäljning estetiska behandlingar, 25 % moms',
  [ACCOUNTS.outVat]: 'Utgående moms 25 %', [ACCOUNTS.inVat]: 'Ingående moms', [ACCOUNTS.nonDeductible]: 'Ej avdragsgill ingående moms' };

async function turnover(companyId: number, year: number, db: Tx | typeof sql = sql) {
  const [r] = await db<{ taxable: number; exempt: number }[]>`SELECT COALESCE(sum(s.net) FILTER (WHERE t.category = 'aesthetic'), 0)::float8 AS taxable, COALESCE(sum(s.net) FILTER (WHERE t.category <> 'aesthetic'), 0)::float8 AS exempt
    FROM care_sales s JOIN care_treatments t ON t.id = s.treatment_id WHERE s.company_id = ${companyId} AND extract(year FROM s.sold_on) = ${year}`;
  return r;
}

export async function overview(companyId: number, year: number) {
  const [treatments, sales, t, [adj], [iv]] = await Promise.all([
    sql<{ id: number; name: string; category: Category; price: number }[]>`SELECT id, name, category, price::float8 AS price FROM care_treatments WHERE company_id = ${companyId} ORDER BY name`,
    sql<{ id: number; treatment_id: number; treatment: string; category: Category; sold_on: string; payer: 'patient' | 'region'; net: number; vat: number; voucher_id: number | null }[]>`
      SELECT s.id, s.treatment_id, t.name AS treatment, t.category, to_char(s.sold_on,'YYYY-MM-DD') AS sold_on, s.payer, s.net::float8 AS net, s.vat::float8 AS vat, s.voucher_id
      FROM care_sales s JOIN care_treatments t ON t.id = s.treatment_id WHERE s.company_id = ${companyId} AND extract(year FROM s.sold_on) = ${year} ORDER BY s.sold_on DESC, s.id DESC LIMIT 100`,
    turnover(companyId, year),
    sql<{ common_vat: number; share_pct: number; non_deductible: number; voucher_id: number | null }[]>`SELECT common_vat::float8 AS common_vat, share_pct, non_deductible::float8 AS non_deductible, voucher_id FROM care_vat_years WHERE company_id = ${companyId} AND year = ${year}`,
    sql<{ vat: number }[]>`SELECT COALESCE(sum(l.debit - l.credit), 0)::float8 AS vat FROM voucher_lines l JOIN vouchers v ON v.id = l.voucher_id
      WHERE v.company_id = ${companyId} AND extract(year FROM v.date) = ${year} AND l.account_number = ${ACCOUNTS.inVat} AND v.source_type IS DISTINCT FROM 'care_vat_year'`,
  ]);
  const prelim = yearAdjustment({ taxable: t.taxable, exempt: t.exempt, commonVat: iv?.vat ?? 0 });
  return {
    treatments: treatments.map((x) => ({ ...x, label: CATEGORY_LABELS[x.category], exempt: exempt(x.category), suspicious: suspicious(x.name, x.category) })),
    sales, taxable: t.taxable, exempt: t.exempt, share: prelim.share, inputVat: iv?.vat ?? 0, adjustment: adj ?? null,
  };
}

export async function addTreatment(actor: Actor, input: Record<string, unknown>) {
  const name = str(input, 'name', { required: true, label: 'Behandling', max: 200 });
  const category = str(input, 'category') as Category;
  if (!['medical', 'dental', 'aesthetic'].includes(category)) throw new ValidationError('Välj kategori');
  const price = parseAmount(str(input, 'price') || '0');
  if (price == null || price < 0) throw new ValidationError('Ogiltigt pris');
  const r = await sql<{ id: number }[]>`INSERT INTO care_treatments (company_id, name, category, price) VALUES (${actor.companyId}, ${name}, ${category}, ${price}) ON CONFLICT (company_id, name) DO NOTHING RETURNING id`;
  if (!r.length) throw new ConflictError('Behandlingen finns redan');
  await auditBy(sql, actor, 'create', 'care_treatment', r[0].id, { category });
  return suspicious(name, category);
}

export async function sell(actor: Actor, input: Record<string, unknown>) {
  const treatmentId = int(input, 'treatment_id', 'Behandling');
  const payer = str(input, 'payer') as 'patient' | 'region';
  if (!['patient', 'region'].includes(payer)) throw new ValidationError('Välj betalare');
  const sold = date(input, 'sold_on', 'Datum');
  const bank = int(input, 'bank_account', 'Bankkonto');
  if (bank < 1900 || bank > 1999) throw new ValidationError('Välj ett bankkonto (19xx)');
  return sql.begin(async (tx) => {
    const [t] = await tx<{ name: string; category: Category; price: number }[]>`SELECT name, category, price::float8 AS price FROM care_treatments WHERE id = ${treatmentId} AND company_id = ${actor.companyId}`;
    if (!t) throw new NotFoundError('Behandlingen');
    if (payer === 'region' && !exempt(t.category)) throw new ValidationError('Regionen ersätter bara vård med medicinskt syfte');
    const amount = str(input, 'amount') ? parseAmount(str(input, 'amount')) : t.price;
    if (amount == null || amount <= 0) throw new ValidationError('Ange beloppet');
    const r = saleLines({ category: t.category, payer, amount, bank });
    for (const l of r.lines) if (NAMES[l.account]) await tx`INSERT INTO accounts (company_id, number, name) VALUES (${actor.companyId}, ${l.account}, ${NAMES[l.account]}) ON CONFLICT DO NOTHING`;
    const [row] = await tx<{ id: number }[]>`INSERT INTO care_sales (company_id, treatment_id, sold_on, payer, net, vat) VALUES (${actor.companyId}, ${treatmentId}, ${sold}, ${payer}, ${r.net}, ${r.vat}) RETURNING id`;
    const v = await createVoucher(tx, { actor, date: sold, description: `${t.name}${payer === 'region' ? ' – ersättning från regionen' : ''}`, lines: fromSigned(r.lines), sourceType: 'care_sale', sourceId: row.id });
    await tx`UPDATE care_sales SET voucher_id = ${v.id} WHERE id = ${row.id}`;
    await auditBy(tx, actor, 'create', 'care_sale', row.id, { net: r.net, vat: r.vat });
    return { vat: r.vat, exempt: exempt(t.category) };
  });
}

/** Jämkning: ej avdragsgill del av årets gemensamma ingående moms flyttas till kostnad (kompletteras om underlaget ändras) */
export async function bookAdjustment(actor: Actor, year: number, input: Record<string, unknown>) {
  const common = parseAmount(str(input, 'common_vat'));
  if (common == null || common < 0) throw new ValidationError('Ange gemensam ingående moms för året');
  const d = date(input, 'date', 'Datum');
  if (Number(d.slice(0, 4)) !== year) throw new ValidationError('Jämkningen bokförs på ett datum inom året');
  return sql.begin(async (tx) => {
    await tx`SELECT pg_advisory_xact_lock(hashtext(${`care_vat:${actor.companyId}:${year}`}))`;
    const t = await turnover(actor.companyId, year, tx);
    if (!t.taxable && !t.exempt) throw new ValidationError('Ingen försäljning registrerad för året');
    const a = yearAdjustment({ taxable: t.taxable, exempt: t.exempt, commonVat: common });
    const [prev] = await tx<{ non_deductible: number }[]>`SELECT non_deductible::float8 AS non_deductible FROM care_vat_years WHERE company_id = ${actor.companyId} AND year = ${year}`;
    const diff = a.nonDeductible - (prev?.non_deductible ?? 0);
    let voucherId: number | null = null;
    if (diff) {
      for (const n of [ACCOUNTS.nonDeductible, ACCOUNTS.inVat]) await tx`INSERT INTO accounts (company_id, number, name) VALUES (${actor.companyId}, ${n}, ${NAMES[n]}) ON CONFLICT DO NOTHING`;
      const v = await createVoucher(tx, { actor, date: d, description: `Jämkning ingående moms ${year}: avdragsandel ${a.share} %`, lines: fromSigned([{ account: ACCOUNTS.nonDeductible, amount: diff }, { account: ACCOUNTS.inVat, amount: -diff }]), sourceType: 'care_vat_year', sourceId: year });
      voucherId = v.id;
    } else if (prev) throw new ConflictError('Jämkningen är redan bokförd med samma underlag');
    await tx`INSERT INTO care_vat_years (company_id, year, common_vat, share_pct, non_deductible, voucher_id) VALUES (${actor.companyId}, ${year}, ${common}, ${a.share}, ${a.nonDeductible}, ${voucherId})
      ON CONFLICT (company_id, year) DO UPDATE SET common_vat = EXCLUDED.common_vat, share_pct = EXCLUDED.share_pct, non_deductible = EXCLUDED.non_deductible, voucher_id = COALESCE(EXCLUDED.voucher_id, care_vat_years.voucher_id)`;
    await auditBy(tx, actor, 'vat_adjust', 'care', actor.companyId, { year, share: a.share, diff });
    return { ...a, diff };
  });
}

/** Att göra: förra året hade både momsfri och momspliktig försäljning men ingen jämkning är bokförd */
export async function todoCount(companyId: number) {
  const year = Number(today().slice(0, 4)) - 1;
  const t = await turnover(companyId, year);
  if (!t.taxable || !t.exempt) return 0;
  const [r] = await sql`SELECT 1 FROM care_vat_years WHERE company_id = ${companyId} AND year = ${year}`;
  return r ? 0 : 1;
}
