import 'server-only';
import { sql } from '@/lib/db';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors';
import { auditBy } from '@/lib/server/audit';
import { createVoucher } from '@/lib/server/ledger';
import { fromSigned } from '@/lib/ledger-lines';
import { parseAmount } from '@/lib/money';
import { MIN_HOURS, SCHABLON, homeOfficeDeduction, type Housing } from '@/lib/home-office';
import { bool, date, int, str } from './input';
import type { Actor } from './actor';

const yearOk = (y: number) => Number.isInteger(y) && y >= 2000 && y <= 2100;
const area = (v: string, label: string) => {
  if (!v) return null;
  const n = Number(v.replace(',', '.'));
  if (!Number.isFinite(n) || n <= 0 || n > 9999) throw new ValidationError(`Ogiltig ${label}`);
  return Math.round(n * 10) / 10;
};

export async function overview(companyId: number, year: number) {
  const [c] = await sql<{ company_type: string }[]>`SELECT company_type FROM companies WHERE id = ${companyId}`;
  const [o] = await sql<{ id: number; housing: Housing; dedicated: boolean; hours: number; room_area: number | null; total_area: number | null; note: string; voucher_id: number | null }[]>`
    SELECT id, housing, dedicated, hours, room_area::float8 AS room_area, total_area::float8 AS total_area, note, voucher_id FROM home_offices WHERE company_id = ${companyId} AND year = ${year}`;
  const costs = o ? await sql<{ id: number; description: string; amount: number }[]>`SELECT id, description, amount::float8 AS amount FROM home_office_costs WHERE office_id = ${o.id} ORDER BY id` : [];
  const total = costs.reduce((a, x) => a + x.amount, 0);
  const result = o ? homeOfficeDeduction({ housing: o.housing, dedicated: o.dedicated, hours: o.hours, roomArea: o.room_area, totalArea: o.total_area, costs: total }) : null;
  return { isEF: c?.company_type === 'EF', office: o ?? null, costs: [...costs], totalCosts: total, result, schablon: SCHABLON, minHours: MIN_HOURS };
}

export async function save(actor: Actor, year: number, input: Record<string, unknown>) {
  if (!yearOk(year)) throw new ValidationError('Ogiltigt år');
  const housing = str(input, 'housing') === 'owned' ? 'owned' : 'rented';
  const hours = int(input, 'hours', 'Timmar');
  if (hours < 0 || hours > 8784) throw new ValidationError('Ogiltigt antal timmar');
  const dedicated = bool(input, 'dedicated');
  const room = area(str(input, 'room_area'), 'yta för arbetsrummet'), total = area(str(input, 'total_area'), 'bostadsyta');
  if (room && total && room > total) throw new ValidationError('Arbetsrummet kan inte vara större än bostaden');
  const [r] = await sql<{ id: number }[]>`INSERT INTO home_offices (company_id, year, housing, dedicated, hours, room_area, total_area, note)
    VALUES (${actor.companyId}, ${year}, ${housing}, ${dedicated}, ${hours}, ${room}, ${total}, ${str(input, 'note', { max: 1000 })})
    ON CONFLICT (company_id, year) DO UPDATE SET housing = EXCLUDED.housing, dedicated = EXCLUDED.dedicated, hours = EXCLUDED.hours,
      room_area = EXCLUDED.room_area, total_area = EXCLUDED.total_area, note = EXCLUDED.note
    WHERE home_offices.voucher_id IS NULL RETURNING id`;
  if (!r) throw new ConflictError('Avdraget för året är redan bokfört');
  await auditBy(sql, actor, 'save', 'home_office', r.id, { year, housing, dedicated, hours });
}

async function office(companyId: number, year: number) {
  const [o] = await sql<{ id: number; voucher_id: number | null }[]>`SELECT id, voucher_id FROM home_offices WHERE company_id = ${companyId} AND year = ${year}`;
  if (!o) throw new ValidationError('Spara uppgifterna om arbetsrummet först');
  if (o.voucher_id) throw new ConflictError('Avdraget för året är redan bokfört');
  return o;
}

export async function addCost(actor: Actor, year: number, input: Record<string, unknown>) {
  const o = await office(actor.companyId, year);
  const amount = parseAmount(str(input, 'amount'));
  if (amount == null || amount <= 0) throw new ValidationError('Ange beloppet');
  const description = str(input, 'description', { required: true, label: 'Kostnad', max: 200 });
  await sql`INSERT INTO home_office_costs (office_id, description, amount) VALUES (${o.id}, ${description}, ${amount})`;
}

export async function removeCost(actor: Actor, year: number, costId: number) {
  const o = await office(actor.companyId, year);
  const r = await sql`DELETE FROM home_office_costs WHERE id = ${costId} AND office_id = ${o.id}`;
  if (!r.count) throw new NotFoundError('Kostnaden');
}

/** Särskilt inrättat arbetsrum: den skäliga delen av bostadskostnaden som betalats privat bokförs som lokalkostnad mot egen insättning */
export async function book(actor: Actor, year: number, input: Record<string, unknown>) {
  const d = date(input, 'date', 'Datum');
  if (Number(d.slice(0, 4)) !== year) throw new ValidationError(`Datumet ska ligga i ${year}`);
  return sql.begin(async (tx) => {
    const [c] = await tx<{ company_type: string }[]>`SELECT company_type FROM companies WHERE id = ${actor.companyId}`;
    if (c?.company_type !== 'EF') throw new ValidationError('Bokföring av arbetsrum gäller enskild firma');
    const [o] = await tx<{ id: number; housing: Housing; dedicated: boolean; hours: number; room_area: number | null; total_area: number | null; voucher_id: number | null }[]>`
      SELECT id, housing, dedicated, hours, room_area::float8 AS room_area, total_area::float8 AS total_area, voucher_id FROM home_offices WHERE company_id = ${actor.companyId} AND year = ${year} FOR UPDATE`;
    if (!o) throw new ValidationError('Spara uppgifterna om arbetsrummet först');
    if (o.voucher_id) throw new ConflictError('Avdraget för året är redan bokfört');
    const [{ s }] = await tx<{ s: number }[]>`SELECT COALESCE(SUM(amount), 0)::float8 AS s FROM home_office_costs WHERE office_id = ${o.id}`;
    const r = homeOfficeDeduction({ housing: o.housing, dedicated: o.dedicated, hours: o.hours, roomArea: o.room_area, totalArea: o.total_area, costs: s });
    if (r.method !== 'dedicated' || r.amount <= 0) throw new ValidationError('Bara skälig del för ett särskilt inrättat arbetsrum bokförs – schablonavdraget görs direkt i NE-bilagan');
    for (const [n, name] of [[5010, 'Lokalhyra'], [2018, 'Övriga egna insättningar']] as const) await tx`INSERT INTO accounts (company_id, number, name) VALUES (${actor.companyId}, ${n}, ${name}) ON CONFLICT DO NOTHING`;
    const v = await createVoucher(tx, { actor, date: d, description: `Arbetsrum i bostaden ${year} – skälig del av bostadskostnaden`,
      lines: fromSigned([{ account: 5010, amount: r.amount }, { account: 2018, amount: -r.amount }]), sourceType: 'home_office', sourceId: o.id });
    await tx`UPDATE home_offices SET voucher_id = ${v.id} WHERE id = ${o.id}`;
    await auditBy(tx, actor, 'book', 'home_office', o.id, { voucher: v.id, amount: r.amount });
    return r.amount;
  });
}
