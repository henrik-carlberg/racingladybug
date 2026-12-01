import 'server-only';
import { sql } from '@/lib/db';
import { NotFoundError, ValidationError } from '@/lib/errors';
import { auditBy } from '@/lib/server/audit';
import { accountSums, openingBalances } from '@/lib/server/ledger';
import { parseAmount, formatAmount } from '@/lib/money';
import { addDays, today } from '@/lib/format';
import { METRICS, compute, headroom, project, quarterEnds, status, type Metric } from '@/lib/covenants';
import type { Actor } from './actor';
import { createDocument, sendDocument } from './documents';
import { str } from './input';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const metricsAt = async (companyId: number, d: string) => compute(await openingBalances(companyId, addDays(d, 1)), await accountSums(companyId, addDays(d, -364), d));

const fmt = (metric: Metric, v: number | null) => (v == null ? '–' : metric === 'min_cash' ? `${formatAmount(v)} kr` : `${v.toLocaleString('sv-SE')} ${METRICS[metric].unit}`);

export async function list(companyId: number) {
  return sql<{ id: number; loan_id: number | null; loan: string | null; lender: string; metric: Metric; threshold: number }[]>`SELECT c.id, c.loan_id, l.name AS loan, c.lender, c.metric, c.threshold::float8 AS threshold
    FROM loan_covenants c LEFT JOIN loans l ON l.id = c.loan_id WHERE c.company_id = ${companyId} ORDER BY c.lender, c.id`;
}

export async function overview(companyId: number) {
  const t = today(), dates = [...quarterEnds(t), t];
  const series = await Promise.all(dates.map((d) => metricsAt(companyId, d)));
  const now = series[series.length - 1];
  const covenants = (await list(companyId)).map((c) => {
    const history = series.map((s) => s[c.metric]);
    const projected = project(history, 1);
    return { ...c, label: METRICS[c.metric].label, value: now[c.metric], history, projected, headroom: headroom(c.metric, now[c.metric], c.threshold),
      status: status(c.metric, now[c.metric], c.threshold, projected), fmtValue: fmt(c.metric, now[c.metric]), fmtThreshold: fmt(c.metric, c.threshold), fmtProjected: fmt(c.metric, projected) };
  });
  const loans = await sql<{ id: number; name: string; lender: string }[]>`SELECT id, name, lender FROM loans WHERE company_id = ${companyId} ORDER BY name`;
  const certificates = await sql<{ id: number; as_of: string; lender: string; document_id: number | null }[]>`SELECT id, to_char(as_of,'YYYY-MM-DD') AS as_of, lender, document_id FROM covenant_certificates WHERE company_id = ${companyId} ORDER BY id DESC LIMIT 20`;
  return { dates, metrics: series.map((s, i) => ({ date: dates[i], ...s })), covenants, loans, certificates, fmt };
}

/** För att göra-listan: antal villkor som är brutna eller nära gränsen just nu */
export async function alerts(companyId: number) {
  const cs = await list(companyId);
  if (!cs.length) return { breach: 0, warning: 0 };
  const now = await metricsAt(companyId, today());
  const st = cs.map((c) => status(c.metric, now[c.metric], c.threshold, null));
  return { breach: st.filter((s) => s === 'breach').length, warning: st.filter((s) => s === 'warning').length };
}

export async function add(actor: Actor, input: Record<string, unknown>) {
  const metric = String(input.metric ?? '') as Metric;
  if (!(metric in METRICS)) throw new ValidationError('Välj nyckeltal');
  const raw = String(input.threshold ?? '').trim();
  const threshold = metric === 'min_cash' ? parseAmount(raw) : Number(raw.replace(',', '.'));
  if (threshold == null || !Number.isFinite(threshold) || raw === '' || Math.abs(threshold) > 1e14) throw new ValidationError('Ange gränsvärdet');
  let loanId: number | null = null, lender = str(input, 'lender', { max: 150 });
  if (String(input.loan_id ?? '')) {
    const [l] = await sql<{ id: number; lender: string }[]>`SELECT id, lender FROM loans WHERE id = ${Number(input.loan_id) || 0} AND company_id = ${actor.companyId}`;
    if (!l) throw new NotFoundError('Lånet');
    loanId = l.id; lender = lender || l.lender;
  }
  const [r] = await sql<{ id: number }[]>`INSERT INTO loan_covenants ${sql({ company_id: actor.companyId, loan_id: loanId, lender, metric, threshold, created_by: actor.userId })} RETURNING id`;
  await auditBy(sql, actor, 'covenant', 'loan_covenant', r.id, { metric, threshold });
}

export async function remove(actor: Actor, id: number) {
  const r = await sql`DELETE FROM loan_covenants WHERE id = ${id} AND company_id = ${actor.companyId} RETURNING id`;
  if (!r.length) throw new NotFoundError('Villkoret');
  await auditBy(sql, actor, 'remove', 'loan_covenant', id);
}

/** Kovenantintyg till banken: aktuella värden mot villkoren, skickas för signering till firmatecknaren */
export async function certificate(actor: Actor, input: Record<string, unknown>) {
  const lender = str(input, 'lender', { max: 150 });
  const name = str(input, 'signer_name', { required: true, label: 'Undertecknare', max: 150 }), email = str(input, 'signer_email', { required: true, label: 'E-post', max: 200 });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new ValidationError('Ogiltig e-postadress');
  const o = await overview(actor.companyId);
  const rows = o.covenants.filter((c) => !lender || c.lender === lender);
  if (!rows.length) throw new ValidationError('Det finns inga villkor för långivaren');
  const [co] = await sql<{ name: string; orgnr: string }[]>`SELECT name, orgnr FROM companies WHERE id = ${actor.companyId}`;
  const t = today();
  const STATUS = { ok: 'Uppfyllt', warning: 'Uppfyllt (nära gränsen)', breach: 'Ej uppfyllt', unknown: 'Kan inte beräknas' };
  const html = `<h1>Kovenantintyg</h1><p>${esc(co.name)} (${esc(co.orgnr)}) intygar att nedanstående finansiella villkor${lender ? ` gentemot ${esc(lender)}` : ''} per ${t} har beräknats ur bolagets bokföring.</p>
<table><thead><tr><th>Villkor</th><th>Lån</th><th>Gräns</th><th>Utfall</th><th>Status</th></tr></thead><tbody>${rows.map((c) => `<tr><td>${esc(c.label)}</td><td>${esc(c.loan ?? '')}</td><td>${METRICS[c.metric].min ? 'minst' : 'högst'} ${esc(c.fmtThreshold)}</td><td>${esc(c.fmtValue)}</td><td>${STATUS[c.status]}</td></tr>`).join('')}</tbody></table>
<p>Nyckeltalen avser senaste tolv månaderna (resultatposter) och balansen per intygsdagen.</p>`;
  const data = rows.map((c) => ({ metric: c.metric, threshold: c.threshold, value: c.value, status: c.status, loan: c.loan }));
  const [r] = await sql<{ id: number }[]>`INSERT INTO covenant_certificates ${sql({ company_id: actor.companyId, as_of: t, lender, data: sql.json(data), created_by: actor.userId })} RETURNING id`;
  const doc = await createDocument(actor, { title: `Kovenantintyg ${t}${lender ? ` – ${lender}` : ''}`, html, source_module: 'kovenanter', source_id: r.id, signers: [{ name, email }] });
  await sendDocument(actor, doc.id);
  await sql`UPDATE covenant_certificates SET document_id = ${doc.id} WHERE id = ${r.id} AND company_id = ${actor.companyId}`;
  await auditBy(sql, actor, 'certificate', 'loan_covenant', r.id, { lender });
  return doc.id;
}
