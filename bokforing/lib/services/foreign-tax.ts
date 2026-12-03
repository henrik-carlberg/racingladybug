import 'server-only';
import { sql } from '@/lib/db';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors';
import { auditBy } from '@/lib/server/audit';
import { parseAmount } from '@/lib/money';
import { CARRY_YEARS, KIND_LABELS, computeYear, creditable, limit, type ForeignKind } from '@/lib/foreign-tax';
import { date, int, str } from './input';
import type { Actor } from './actor';

const yearOk = (y: number) => Number.isInteger(y) && y >= 2000 && y <= 2100;
type ItemRow = { id: number; country: string; kind: ForeignKind; payer: string; received_on: string; gross: number; withheld: number; treaty_pct: number | null; reclaim_status: string; refunded: number };
type YearRow = { year: number; taxable_income: number; foreign_income: number; swedish_tax: number; credited: number; carried: number; used: { year: number; amount: number }[] };

const items = (companyId: number, year: number) => sql<ItemRow[]>`SELECT id, country, kind, payer, to_char(received_on,'YYYY-MM-DD') AS received_on, gross::float8 AS gross, withheld::float8 AS withheld,
  treaty_pct::float8 AS treaty_pct, reclaim_status, refunded::float8 AS refunded FROM foreign_tax_items WHERE company_id = ${companyId} AND year = ${year} ORDER BY received_on, id`;

export async function overview(companyId: number, year: number) {
  const [list, years] = await Promise.all([items(companyId, year),
    sql<YearRow[]>`SELECT year, taxable_income::float8 AS taxable_income, foreign_income::float8 AS foreign_income, swedish_tax::float8 AS swedish_tax, credited::float8 AS credited,
      carried::float8 AS carried, used FROM foreign_tax_years WHERE company_id = ${companyId} ORDER BY year DESC`]);
  const rows = list.map((i) => ({ ...i, label: KIND_LABELS[i.kind], ...creditable({ gross: i.gross, withheld: i.withheld, treatyPct: i.treaty_pct, refunded: i.refunded }) }));
  const totals = { gross: rows.reduce((s, r) => s + r.gross, 0), creditable: rows.reduce((s, r) => s + r.creditable, 0), excess: rows.reduce((s, r) => s + r.excess, 0) };
  const thisYear = years.find((y) => y.year === year) ?? null;
  const carryover = years.filter((y) => y.year < year && y.year >= year - CARRY_YEARS && y.carried > 0).map((y) => ({ year: y.year, amount: y.carried, lastYear: y.year + CARRY_YEARS }));
  const toReclaim = rows.filter((r) => r.excess > 0 && r.reclaim_status === 'none').length;
  return { year, rows, totals, thisYear, carryover, toReclaim, laterSaved: years.some((y) => y.year > year) };
}

export async function addItem(actor: Actor, year: number, input: Record<string, unknown>) {
  if (!yearOk(year)) throw new ValidationError('Ogiltigt år');
  const country = str(input, 'country').toUpperCase();
  if (!/^[A-Z]{2}$/.test(country) || country === 'SE') throw new ValidationError('Ange källstaten med landskod');
  const kind = str(input, 'kind') as ForeignKind;
  if (!(kind in KIND_LABELS)) throw new ValidationError('Välj typ av inkomst');
  const received = date(input, 'received_on', 'Datum');
  if (Number(received.slice(0, 4)) !== year) throw new ValidationError(`Datumet ska ligga i ${year}`);
  const gross = parseAmount(str(input, 'gross')), withheld = parseAmount(str(input, 'withheld') || '0');
  if (gross == null || gross <= 0) throw new ValidationError('Ange bruttobeloppet i kronor');
  if (withheld == null || withheld < 0 || withheld > gross) throw new ValidationError('Källskatten måste vara mellan noll och bruttobeloppet');
  const t = str(input, 'treaty_pct');
  const treaty = t ? Number(t.replace(',', '.')) : null;
  if (treaty != null && (!Number.isFinite(treaty) || treaty < 0 || treaty > 100)) throw new ValidationError('Ogiltig avtalssats');
  const [r] = await sql<{ id: number }[]>`INSERT INTO foreign_tax_items (company_id, year, country, kind, payer, received_on, gross, withheld, treaty_pct)
    VALUES (${actor.companyId}, ${year}, ${country}, ${kind}, ${str(input, 'payer', { max: 200 })}, ${received}, ${gross}, ${withheld}, ${treaty}) RETURNING id`;
  await auditBy(sql, actor, 'create', 'foreign_tax_item', r.id, { country, gross, withheld });
}

/** Återkrav av källskatt utöver skatteavtalet */
export async function reclaim(actor: Actor, id: number, input: Record<string, unknown>) {
  const status = str(input, 'status') === 'refunded' ? 'refunded' : 'claimed';
  const refunded = status === 'refunded' ? parseAmount(str(input, 'refunded')) : 0;
  if (refunded == null || refunded < 0) throw new ValidationError('Ange återbetalt belopp');
  const r = await sql`UPDATE foreign_tax_items SET reclaim_status = ${status}, refunded = ${refunded} WHERE id = ${id} AND company_id = ${actor.companyId} AND ${refunded} <= withheld AND NOT (${status} = 'claimed' AND reclaim_status = 'refunded') RETURNING id`;
  if (!r.length) throw new NotFoundError('Posten (eller så är den redan återbetald)');
  await auditBy(sql, actor, 'reclaim', 'foreign_tax_item', id, { status, refunded });
}

/** Årets avräkning: spärrbelopp, avräknat belopp och belopp som sparas till kommande år */
export async function computeAndSave(actor: Actor, year: number, input: Record<string, unknown>) {
  if (!yearOk(year)) throw new ValidationError('Ogiltigt år');
  const taxable = parseAmount(str(input, 'taxable_income')), tax = parseAmount(str(input, 'swedish_tax'));
  if (taxable == null || tax == null || tax < 0) throw new ValidationError('Ange överskott och svensk skatt före avräkning');
  const fi = str(input, 'foreign_income');
  return sql.begin(async (tx) => {
    await tx`SELECT pg_advisory_xact_lock(hashtext(${`foreigntax:${actor.companyId}`}))`;
    const [later] = await tx`SELECT 1 FROM foreign_tax_years WHERE company_id = ${actor.companyId} AND year > ${year} LIMIT 1`;
    if (later) throw new ConflictError('Ett senare år är redan beräknat – räkna om från det äldsta året');
    // Räknas året om: lämna tillbaka tidigare använda sparade belopp först
    const [prev] = await tx<{ used: { year: number; amount: number }[] }[]>`SELECT used FROM foreign_tax_years WHERE company_id = ${actor.companyId} AND year = ${year} FOR UPDATE`;
    for (const u of prev?.used ?? []) await tx`UPDATE foreign_tax_years SET carried = carried + ${u.amount} WHERE company_id = ${actor.companyId} AND year = ${u.year}`;
    const list = await tx<ItemRow[]>`SELECT id, country, kind, payer, '' AS received_on, gross::float8 AS gross, withheld::float8 AS withheld, treaty_pct::float8 AS treaty_pct, reclaim_status, refunded::float8 AS refunded
      FROM foreign_tax_items WHERE company_id = ${actor.companyId} AND year = ${year}`;
    const cred = list.reduce((s, i) => s + creditable({ gross: i.gross, withheld: i.withheld, treatyPct: i.treaty_pct, refunded: i.refunded }).creditable, 0);
    const foreignIncome = fi ? parseAmount(fi) : list.reduce((s, i) => s + i.gross, 0);
    if (foreignIncome == null || foreignIncome < 0) throw new ValidationError('Ogiltig utländsk inkomst');
    const carried = await tx<{ year: number; amount: number }[]>`SELECT year, carried::float8 AS amount FROM foreign_tax_years WHERE company_id = ${actor.companyId} AND year < ${year} AND carried > 0`;
    const lim = limit(tax, foreignIncome, taxable);
    const r = computeYear({ year, creditable: cred, limit: lim, carried: [...carried] });
    for (const u of r.used) await tx`UPDATE foreign_tax_years SET carried = carried - ${u.amount} WHERE company_id = ${actor.companyId} AND year = ${u.year}`;
    await tx`INSERT INTO foreign_tax_years (company_id, year, taxable_income, foreign_income, swedish_tax, credited, carried, used)
      VALUES (${actor.companyId}, ${year}, ${taxable}, ${foreignIncome}, ${tax}, ${r.credited}, ${r.carry}, ${tx.json(r.used)})
      ON CONFLICT (company_id, year) DO UPDATE SET taxable_income = EXCLUDED.taxable_income, foreign_income = EXCLUDED.foreign_income, swedish_tax = EXCLUDED.swedish_tax,
        credited = EXCLUDED.credited, carried = EXCLUDED.carried, used = EXCLUDED.used`;
    await auditBy(tx, actor, 'compute', 'foreign_tax_year', year, { limit: lim, credited: r.credited, carry: r.carry });
    return { limit: lim, ...r };
  });
}

export async function reclaimCount(companyId: number) {
  const [r] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM foreign_tax_items WHERE company_id = ${companyId} AND reclaim_status = 'none' AND treaty_pct IS NOT NULL
    AND withheld > round(gross * treaty_pct / 100)`;
  return r.n;
}
