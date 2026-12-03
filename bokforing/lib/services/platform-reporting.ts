import 'server-only';
import { sql } from '@/lib/db';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors';
import { auditBy } from '@/lib/server/audit';
import { parseAmount } from '@/lib/money';
import { today } from '@/lib/format';
import { ACTIVITY_LABELS, missingData, reportDeadline, sellerSummary, type Activity } from '@/lib/platform-reporting';
import { bool, date, int, str } from './input';
import type { Actor } from './actor';

const yearOk = (y: number) => Number.isInteger(y) && y >= 2023 && y <= 2100;

export async function overview(companyId: number, year: number) {
  const [[set], sellers, sales, [report]] = await Promise.all([
    sql<{ eur_rate: number }[]>`SELECT eur_rate::float8 AS eur_rate FROM platform_settings WHERE company_id = ${companyId}`,
    sql<{ id: number; name: string; entity: boolean; tin: string; vat_no: string; birth_date: string | null; address: string; country: string; iban: string }[]>`
      SELECT id, name, entity, tin, vat_no, to_char(birth_date,'YYYY-MM-DD') AS birth_date, address, country, iban FROM platform_sellers WHERE company_id = ${companyId} ORDER BY name, id`,
    sql<{ seller_id: number; quarter: number; activity: Activity; consideration: number; fees: number; activities: number }[]>`
      SELECT seller_id, quarter, activity, consideration::float8 AS consideration, fees::float8 AS fees, activities FROM platform_sales WHERE company_id = ${companyId} AND year = ${year}`,
    sql<{ filed_on: string; reference: string }[]>`SELECT to_char(filed_on,'YYYY-MM-DD') AS filed_on, reference FROM platform_reports WHERE company_id = ${companyId} AND year = ${year}`,
  ]);
  const eurRate = set?.eur_rate ?? 11;
  const rows = sellers.map((s) => {
    const mine = sales.filter((x) => x.seller_id === s.id);
    const sum = sellerSummary(mine, eurRate);
    const missing = missingData({ name: s.name, entity: s.entity, tin: s.tin, vatNo: s.vat_no, birthDate: s.birth_date, address: s.address, iban: s.iban });
    return { ...s, ...sum, activities: [...new Set(mine.map((m) => m.activity))].map((a) => ACTIVITY_LABELS[a]), missing, hasSales: mine.length > 0 };
  });
  const reportable = rows.filter((r) => r.hasSales && !r.exempt);
  return { year, eurRate, sellers: rows, reportable: reportable.length, exempt: rows.filter((r) => r.hasSales && r.exempt).length,
    incomplete: reportable.filter((r) => r.missing.length).length, report: report ?? null, deadline: reportDeadline(year) };
}

export async function saveRate(actor: Actor, input: Record<string, unknown>) {
  const rate = Number(str(input, 'eur_rate').replace(',', '.'));
  if (!Number.isFinite(rate) || rate <= 0 || rate > 1000) throw new ValidationError('Ogiltig eurokurs');
  await sql`INSERT INTO platform_settings (company_id, eur_rate) VALUES (${actor.companyId}, ${rate}) ON CONFLICT (company_id) DO UPDATE SET eur_rate = EXCLUDED.eur_rate`;
}

function sellerInput(input: Record<string, unknown>) {
  const country = (str(input, 'country') || 'SE').toUpperCase();
  if (!/^[A-Z]{2}$/.test(country)) throw new ValidationError('Ange landskod med två bokstäver');
  return { name: str(input, 'name', { required: true, label: 'Namn', max: 200 }), entity: bool(input, 'entity'), tin: str(input, 'tin', { max: 40 }), vat_no: str(input, 'vat_no', { max: 40 }),
    birth_date: date(input, 'birth_date', 'Födelsedatum', false) || null, address: str(input, 'address', { max: 300 }), country, iban: str(input, 'iban', { max: 40 }).replace(/\s/g, '') };
}

export async function addSeller(actor: Actor, input: Record<string, unknown>) {
  const s = sellerInput(input);
  const [r] = await sql<{ id: number }[]>`INSERT INTO platform_sellers (company_id, name, entity, tin, vat_no, birth_date, address, country, iban)
    VALUES (${actor.companyId}, ${s.name}, ${s.entity}, ${s.tin}, ${s.vat_no}, ${s.birth_date}, ${s.address}, ${s.country}, ${s.iban}) RETURNING id`;
  await auditBy(sql, actor, 'create', 'platform_seller', r.id, { name: s.name });
  return r.id;
}

export async function updateSeller(actor: Actor, id: number, input: Record<string, unknown>) {
  const s = sellerInput(input);
  const r = await sql`UPDATE platform_sellers SET name = ${s.name}, entity = ${s.entity}, tin = ${s.tin}, vat_no = ${s.vat_no}, birth_date = ${s.birth_date}, address = ${s.address},
    country = ${s.country}, iban = ${s.iban} WHERE id = ${id} AND company_id = ${actor.companyId} RETURNING id`;
  if (!r.length) throw new NotFoundError('Säljaren');
}

/** Ersättning för ett kvartal och en verksamhet – ersätter tidigare uppgift för samma kvartal */
export async function saveSale(actor: Actor, year: number, input: Record<string, unknown>) {
  if (!yearOk(year)) throw new ValidationError('Ogiltigt år');
  const sellerId = int(input, 'seller_id', 'Säljare');
  const quarter = int(input, 'quarter', 'Kvartal');
  if (quarter < 1 || quarter > 4) throw new ValidationError('Ogiltigt kvartal');
  const activity = str(input, 'activity') as Activity;
  if (!(activity in ACTIVITY_LABELS)) throw new ValidationError('Välj verksamhet');
  const consideration = parseAmount(str(input, 'consideration'));
  if (consideration == null || consideration < 0) throw new ValidationError('Ange ersättningen');
  const fees = parseAmount(str(input, 'fees') || '0') ?? 0;
  if (fees < 0) throw new ValidationError('Avgifterna kan inte vara negativa');
  const count = int(input, 'activities', 'Antal transaktioner');
  if (count < 0) throw new ValidationError('Ogiltigt antal');
  const [s] = await sql`SELECT 1 FROM platform_sellers WHERE id = ${sellerId} AND company_id = ${actor.companyId}`;
  if (!s) throw new NotFoundError('Säljaren');
  const [filed] = await sql`SELECT 1 FROM platform_reports WHERE company_id = ${actor.companyId} AND year = ${year}`;
  if (filed) throw new ConflictError(`Rapporten för ${year} är redan lämnad`);
  await sql`INSERT INTO platform_sales (company_id, seller_id, year, quarter, activity, consideration, fees, activities)
    VALUES (${actor.companyId}, ${sellerId}, ${year}, ${quarter}, ${activity}, ${consideration}, ${fees}, ${count})
    ON CONFLICT (seller_id, year, quarter, activity) DO UPDATE SET consideration = EXCLUDED.consideration, fees = EXCLUDED.fees, activities = EXCLUDED.activities`;
}

export async function markFiled(actor: Actor, year: number, input: Record<string, unknown>) {
  if (!yearOk(year)) throw new ValidationError('Ogiltigt år');
  const d = date(input, 'filed_on', 'Datum');
  if (d > today()) throw new ValidationError('Datumet kan inte ligga i framtiden');
  const o = await overview(actor.companyId, year);
  if (o.incomplete) throw new ValidationError(`${o.incomplete} säljare saknar uppgifter som måste rapporteras`);
  const r = await sql`INSERT INTO platform_reports (company_id, year, filed_on, reference) VALUES (${actor.companyId}, ${year}, ${d}, ${str(input, 'reference', { max: 100 })})
    ON CONFLICT DO NOTHING RETURNING year`;
  if (!r.length) throw new ConflictError('Rapporten är redan markerad som lämnad');
  await auditBy(sql, actor, 'filed', 'platform_report', year, { reportable: o.reportable });
}

/** Förra årets rapport är inte lämnad fast det finns försäljning */
export async function pendingReport(companyId: number) {
  const prev = Number(today().slice(0, 4)) - 1;
  const [r] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM platform_sales s WHERE s.company_id = ${companyId} AND s.year = ${prev}
    AND NOT EXISTS (SELECT 1 FROM platform_reports p WHERE p.company_id = ${companyId} AND p.year = ${prev})`;
  return r.n > 0 ? prev : null;
}
