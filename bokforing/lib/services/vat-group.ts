import 'server-only';
import { sql } from '@/lib/db';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors';
import { auditBy } from '@/lib/server/audit';
import { parseAmount } from '@/lib/money';
import { addDays, today } from '@/lib/format';
import { lastDay } from '@/lib/assets';
import { groupReturn, issues, memberOn, normOrg, type Issue } from '@/lib/vat-group';
import { bool, date, str } from './input';
import type { Actor } from './actor';

const periodOk = (p: string) => /^\d{4}-(0[1-9]|1[0-2])$/.test(p);

type MemberRow = { id: number; name: string; orgnr: string; fi_supervised: boolean; se_establishment: boolean; joined_on: string; left_on: string | null; change_reported: boolean };

/** Fakturor till och från medlemmar i gruppen som ändå har moms (omsättning inom gruppen är utanför momsen) */
async function flagged(companyId: number, since?: string) {
  const from = since ?? '1900-01-01';
  const [out, inn] = await Promise.all([
    sql<{ id: number; number: number | null; date: string; party: string; vat: number }[]>`
      SELECT i.id, i.invoice_number AS number, to_char(i.invoice_date,'YYYY-MM-DD') AS date, c.name AS party, i.total_vat::float8 AS vat
      FROM invoices i JOIN customers c ON c.id = i.customer_id
      JOIN vat_group_members m ON m.company_id = i.company_id AND m.orgnr = right(regexp_replace(c.orgnr, '\\D', '', 'g'), 10)
      WHERE i.company_id = ${companyId} AND i.status IN ('booked','paid') AND i.total_vat <> 0 AND i.invoice_date >= ${from}
        AND i.invoice_date >= m.joined_on AND (m.left_on IS NULL OR i.invoice_date <= m.left_on)
      ORDER BY i.invoice_date DESC LIMIT 100`,
    sql<{ id: number; number: string; date: string; party: string; vat: number }[]>`
      SELECT si.id, si.invoice_number::text AS number, to_char(si.invoice_date,'YYYY-MM-DD') AS date, s.name AS party, si.vat::float8 AS vat
      FROM supplier_invoices si JOIN suppliers s ON s.id = si.supplier_id
      JOIN vat_group_members m ON m.company_id = si.company_id AND m.orgnr = right(regexp_replace(s.orgnr, '\\D', '', 'g'), 10)
      WHERE si.company_id = ${companyId} AND si.vat <> 0 AND si.invoice_date >= ${from}
        AND si.invoice_date >= m.joined_on AND (m.left_on IS NULL OR si.invoice_date <= m.left_on)
      ORDER BY si.invoice_date DESC LIMIT 100`,
  ]);
  return { sales: [...out], purchases: [...inn] };
}

/** Grupphuvudmannens egen moms för perioden ur bokföringen */
async function ownVat(companyId: number, period: string) {
  const [r] = await sql<{ output: number; input: number }[]>`
    SELECT COALESCE(sum(CASE WHEN l.account_number BETWEEN 2610 AND 2639 THEN l.credit - l.debit END), 0)::float8 AS output,
           COALESCE(sum(CASE WHEN l.account_number BETWEEN 2640 AND 2649 THEN l.debit - l.credit END), 0)::float8 AS input
    FROM voucher_lines l JOIN vouchers v ON v.id = l.voucher_id
    WHERE v.company_id = ${companyId} AND to_char(v.date, 'YYYY-MM') = ${period}`;
  return { output: Math.max(0, r.output), input: Math.max(0, r.input) };
}

export async function overview(companyId: number, period: string) {
  if (!periodOk(period)) throw new ValidationError('Ogiltig period');
  const [[group], [company], members, saved, own, f] = await Promise.all([
    sql<{ group_vat_no: string; registered_on: string | null; head_fi_supervised: boolean }[]>`
      SELECT group_vat_no, to_char(registered_on,'YYYY-MM-DD') AS registered_on, head_fi_supervised FROM vat_groups WHERE company_id = ${companyId}`,
    sql<{ name: string; orgnr: string }[]>`SELECT name, orgnr FROM companies WHERE id = ${companyId}`,
    sql<MemberRow[]>`SELECT id, name, orgnr, fi_supervised, se_establishment, to_char(joined_on,'YYYY-MM-DD') AS joined_on, to_char(left_on,'YYYY-MM-DD') AS left_on, change_reported
      FROM vat_group_members WHERE company_id = ${companyId} ORDER BY name`,
    sql<{ member_id: number; output_vat: number; input_vat: number }[]>`SELECT member_id, output_vat::float8 AS output_vat, input_vat::float8 AS input_vat FROM vat_group_returns WHERE company_id = ${companyId} AND period = ${period}`,
    ownVat(companyId, period),
    flagged(companyId),
  ]);
  const last = lastDay(period);
  const rows = members.map((m) => {
    const s = saved.find((x) => x.member_id === m.id);
    const iss = issues({ fiSupervised: m.fi_supervised, seEstablishment: m.se_establishment });
    return { ...m, issues: iss as Issue[], active: memberOn({ joinedOn: m.joined_on, leftOn: m.left_on }, last) || memberOn({ joinedOn: m.joined_on, leftOn: m.left_on }, `${period}-01`),
      output: s?.output_vat ?? 0, input: s?.input_vat ?? 0, saved: !!s };
  });
  const head = { name: company?.name ?? '', orgnr: company?.orgnr ?? '', ...own, issues: group ? issues({ fiSupervised: group.head_fi_supervised, seEstablishment: true }) : [] };
  const active = rows.filter((r) => r.active);
  const ret = groupReturn([{ output: head.output, input: head.input }, ...active.map((r) => ({ output: r.output, input: r.input }))]);
  return { group: group ?? null, head, members: rows, ret, missing: active.filter((r) => !r.saved).length, flagged: f,
    unreported: rows.filter((r) => !r.change_reported).length };
}

export async function saveGroup(actor: Actor, input: Record<string, unknown>) {
  const no = str(input, 'group_vat_no', { max: 20 }).toUpperCase().replace(/\s/g, '');
  if (no && !/^SE\d{12}$/.test(no)) throw new ValidationError('Gruppens momsregistreringsnummer anges som SE följt av tolv siffror');
  const reg = date(input, 'registered_on', 'Registrerad', false) || null;
  const fi = bool(input, 'head_fi_supervised');
  await sql`INSERT INTO vat_groups (company_id, group_vat_no, registered_on, head_fi_supervised) VALUES (${actor.companyId}, ${no}, ${reg}, ${fi})
    ON CONFLICT (company_id) DO UPDATE SET group_vat_no = EXCLUDED.group_vat_no, registered_on = EXCLUDED.registered_on, head_fi_supervised = EXCLUDED.head_fi_supervised`;
  await auditBy(sql, actor, 'update', 'vat_group', actor.companyId, { no, fi });
  return { issues: issues({ fiSupervised: fi, seEstablishment: true }) };
}

export async function addMember(actor: Actor, input: Record<string, unknown>) {
  const name = str(input, 'name', { required: true, label: 'Företag', max: 200 });
  const orgnr = normOrg(str(input, 'orgnr', { required: true, label: 'Organisationsnummer', max: 20 }));
  if (!/^\d{10}$/.test(orgnr)) throw new ValidationError('Organisationsnumret ska ha tio siffror');
  const [c] = await sql<{ orgnr: string }[]>`SELECT orgnr FROM companies WHERE id = ${actor.companyId}`;
  if (c && normOrg(c.orgnr) === orgnr) throw new ValidationError('Grupphuvudmannen ingår redan i gruppen');
  const joined = date(input, 'joined_on', 'Ingår från');
  const fi = bool(input, 'fi_supervised'), se = bool(input, 'se_establishment');
  const [r] = await sql<{ id: number }[]>`INSERT INTO vat_group_members (company_id, name, orgnr, fi_supervised, se_establishment, joined_on)
    VALUES (${actor.companyId}, ${name}, ${orgnr}, ${fi}, ${se}, ${joined}) ON CONFLICT (company_id, orgnr) DO NOTHING RETURNING id`;
  if (!r) throw new ConflictError('Företaget finns redan i gruppen');
  await auditBy(sql, actor, 'create', 'vat_group_member', r.id, { orgnr, fi, se });
  return { issues: issues({ fiSupervised: fi, seEstablishment: se }) };
}

export async function leave(actor: Actor, id: number, input: Record<string, unknown>) {
  const d = date(input, 'left_on', 'Utträde');
  const r = await sql`UPDATE vat_group_members SET left_on = ${d}, change_reported = false WHERE id = ${id} AND company_id = ${actor.companyId} AND left_on IS NULL AND joined_on <= ${d} RETURNING id`;
  if (!r.length) throw new ConflictError('Medlemmen finns inte, har redan gått ur eller utträdet är före inträdet');
  await auditBy(sql, actor, 'leave', 'vat_group_member', id, { left_on: d });
}

export async function markReported(actor: Actor, id: number) {
  const r = await sql`UPDATE vat_group_members SET change_reported = true WHERE id = ${id} AND company_id = ${actor.companyId} AND NOT change_reported RETURNING id`;
  if (!r.length) throw new NotFoundError('Ändringen');
  await auditBy(sql, actor, 'reported', 'vat_group_member', id, {});
}

export async function saveMemberReturn(actor: Actor, memberId: number, period: string, input: Record<string, unknown>) {
  if (!periodOk(period)) throw new ValidationError('Ogiltig period');
  const out = parseAmount(str(input, 'output_vat') || '0'), inn = parseAmount(str(input, 'input_vat') || '0');
  if (out == null || inn == null || out < 0 || inn < 0) throw new ValidationError('Ange utgående och ingående moms');
  const [m] = await sql<{ id: number }[]>`SELECT id FROM vat_group_members WHERE id = ${memberId} AND company_id = ${actor.companyId}`;
  if (!m) throw new NotFoundError('Medlemmen');
  await sql`INSERT INTO vat_group_returns (company_id, period, member_id, output_vat, input_vat) VALUES (${actor.companyId}, ${period}, ${memberId}, ${out}, ${inn})
    ON CONFLICT (company_id, period, member_id) DO UPDATE SET output_vat = EXCLUDED.output_vat, input_vat = EXCLUDED.input_vat`;
  await auditBy(sql, actor, 'vat_return', 'vat_group_member', memberId, { period, out, inn });
}

/** Att göra: ändringar i gruppen som inte anmälts och fakturor med moms inom gruppen senaste 90 dagarna */
export async function todoCount(companyId: number) {
  const [[{ n }], f] = await Promise.all([
    sql<{ n: number }[]>`SELECT count(*)::int AS n FROM vat_group_members WHERE company_id = ${companyId} AND NOT change_reported`,
    flagged(companyId, addDays(today(), -90)),
  ]);
  return n + f.sales.length + f.purchases.length;
}
