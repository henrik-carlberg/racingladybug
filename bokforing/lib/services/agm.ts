import 'server-only';
import { sql } from '@/lib/db';
import { NotFoundError, ValidationError } from '@/lib/errors';
import { auditBy } from '@/lib/server/audit';
import { parseAmount } from '@/lib/money';
import { today } from '@/lib/format';
import { agmDates, checklist } from '@/lib/agm';
import type { Actor } from './actor';
import { createMeeting } from './board-meetings';
import { decideDividend, dividendStatus } from './owners';
import { getRegister } from './shares';

const fyFor = async (companyId: number, fyId: number) => (await sql<{ id: number; start: string; end: string }[]>`SELECT id, to_char(start_date,'YYYY-MM-DD') AS start, to_char(end_date,'YYYY-MM-DD') AS end FROM fiscal_years WHERE id = ${fyId} AND company_id = ${companyId}`)[0];

export async function overview(companyId: number, fyId: number | null) {
  const t = today();
  const years = await sql<{ id: number; start: string; end: string }[]>`SELECT id, to_char(start_date,'YYYY-MM-DD') AS start, to_char(end_date,'YYYY-MM-DD') AS end FROM fiscal_years WHERE company_id = ${companyId} AND end_date < ${t} ORDER BY end_date DESC LIMIT 6`;
  const fy = years.find((y) => y.id === fyId) ?? years[0] ?? null;
  if (!fy) return { years, fy: null };
  const [plan] = await sql<{ meeting_id: number | null; notice_sent_on: string | null; dividend_voucher_id: number | null; filed_on: string | null }[]>`SELECT meeting_id, to_char(notice_sent_on,'YYYY-MM-DD') AS notice_sent_on, dividend_voucher_id, to_char(filed_on,'YYYY-MM-DD') AS filed_on
    FROM agm_plans WHERE company_id = ${companyId} AND fiscal_year_id = ${fy.id}`;
  const meetings = await sql<{ id: number; date: string; status: string; place: string }[]>`SELECT id, to_char(date,'YYYY-MM-DD') AS date, status, place FROM board_meetings WHERE company_id = ${companyId} AND kind = 'agm' AND date > ${fy.end} ORDER BY date`;
  const meeting = meetings.find((m) => m.id === plan?.meeting_id) ?? null;
  const register = await getRegister(companyId).catch(() => null);
  const div = await dividendStatus(companyId);
  return { years, fy, plan: plan ?? null, meetings, meeting, dates: agmDates(fy.end, meeting?.date ?? null), free: div.free,
    roll: (register?.holders ?? []).map((h) => ({ name: h.name, holder_id: h.holder_id, shares: h.shares, votePct: h.votePct })),
    steps: checklist({ fyEnd: fy.end, today: t, meeting, noticeSent: plan?.notice_sent_on ?? null, dividendProposed: false, dividendBooked: !!plan?.dividend_voucher_id, filed: plan?.filed_on ?? null }) };
}

async function upsert(actor: Actor, fyId: number, patch: Record<string, unknown>) {
  if (!(await fyFor(actor.companyId, fyId))) throw new NotFoundError('Räkenskapsåret');
  await sql`INSERT INTO agm_plans (company_id, fiscal_year_id) VALUES (${actor.companyId}, ${fyId}) ON CONFLICT DO NOTHING`;
  await sql`UPDATE agm_plans SET ${sql(patch)} WHERE company_id = ${actor.companyId} AND fiscal_year_id = ${fyId}`;
}
const isoOrThrow = (v: unknown, label: string) => { const s = String(v ?? ''); if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw new ValidationError(`Ange ${label}`); return s; };

/** Skapar årsstämman (med dagordningen för årsstämma) eller kopplar en befintlig */
export async function setMeeting(actor: Actor, fyId: number, input: Record<string, unknown>) {
  const fy = await fyFor(actor.companyId, fyId);
  if (!fy) throw new NotFoundError('Räkenskapsåret');
  let id: number;
  if (String(input.meeting_id ?? '')) {
    const [m] = await sql<{ id: number }[]>`SELECT id FROM board_meetings WHERE id = ${Number(input.meeting_id) || 0} AND company_id = ${actor.companyId} AND kind = 'agm'`;
    if (!m) throw new NotFoundError('Stämman');
    id = m.id;
  } else {
    const d = isoOrThrow(input.date, 'datum för stämman');
    if (d <= fy.end) throw new ValidationError('Årsstämman hålls efter räkenskapsårets slut');
    id = await createMeeting(actor, { kind: 'agm', date: d, place: input.place ?? '' });
  }
  await upsert(actor, fyId, { meeting_id: id });
  await auditBy(sql, actor, 'meeting', 'agm', fyId, { meeting: id });
}
export async function markNotice(actor: Actor, fyId: number, input: Record<string, unknown>) {
  await upsert(actor, fyId, { notice_sent_on: isoOrThrow(input.date, 'datum för kallelsen') });
}
export async function markFiled(actor: Actor, fyId: number, input: Record<string, unknown>) {
  await upsert(actor, fyId, { filed_on: isoOrThrow(input.date, 'datum för inlämningen') });
}
/** Stämmans beslut om utdelning bokförs (2091 → 2898) och kopplas till årets stämma */
export async function bookDividend(actor: Actor, fyId: number, input: Record<string, unknown>) {
  const [p] = await sql<{ meeting_id: number | null; dividend_voucher_id: number | null; date: string | null }[]>`SELECT p.meeting_id, p.dividend_voucher_id, to_char(m.date,'YYYY-MM-DD') AS date FROM agm_plans p
    LEFT JOIN board_meetings m ON m.id = p.meeting_id AND m.company_id = p.company_id WHERE p.company_id = ${actor.companyId} AND p.fiscal_year_id = ${fyId}`;
  if (!p?.meeting_id || !p.date) throw new ValidationError('Planera stämman först');
  if (p.dividend_voucher_id) throw new ValidationError('Utdelningen för året är redan bokförd');
  const amount = parseAmount(String(input.amount ?? '').trim());
  if (amount == null || amount <= 0) throw new ValidationError('Ange beslutad utdelning');
  const v = await decideDividend(actor, { amount: String(amount), date: p.date });
  await upsert(actor, fyId, { dividend_voucher_id: v.id });
  return v.id;
}
