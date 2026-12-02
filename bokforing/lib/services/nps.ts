import 'server-only';
import { randomBytes } from 'node:crypto';
import { sql } from '@/lib/db';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors';
import { auditBy } from '@/lib/server/audit';
import { mailConfigured, sendMail } from '@/lib/server/mail';
import { today } from '@/lib/format';
import { byMonth, nps, surveyText } from '@/lib/nps';
import type { Actor } from './actor';
import { str } from './input';

type Settings = { enabled: boolean; delay_days: number; min_days_between: number; question: string };
export async function settings(companyId: number): Promise<Settings> {
  const [s] = await sql<Settings[]>`SELECT enabled, delay_days, min_days_between, question FROM nps_settings WHERE company_id = ${companyId}`;
  return s ?? { enabled: false, delay_days: 3, min_days_between: 90, question: 'Hur troligt är det att du skulle rekommendera oss till en vän eller kollega?' };
}
const baseUrl = () => (process.env.APP_URL || process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000').replace(/\/$/, '');

/** Skapar en enkät och skickar den med e-post (om e-post är konfigurerad). Returnerar länken. */
async function createSurvey(companyId: number, customerId: number, invoiceId: number | null) {
  const [c] = await sql<{ name: string; email: string }[]>`SELECT name, email FROM customers WHERE id = ${customerId} AND company_id = ${companyId}`;
  if (!c) throw new NotFoundError('Kunden');
  if (!c.email) throw new ValidationError('Kunden saknar e-postadress');
  const token = randomBytes(24).toString('base64url');
  await sql`INSERT INTO nps_surveys ${sql({ company_id: companyId, customer_id: customerId, invoice_id: invoiceId, token, email: c.email })}`;
  const s = await settings(companyId);
  const [co] = await sql<{ name: string }[]>`SELECT name FROM companies WHERE id = ${companyId}`;
  const url = `${baseUrl()}/enkat/${token}`;
  if (mailConfigured()) await sendMail(c.email, `Vad tycker du om ${co.name}?`, surveyText({ company: co.name, customer: c.name, question: s.question, url }));
  return { token, url };
}

export async function sendTo(actor: Actor, customerId: number) {
  const r = await createSurvey(actor.companyId, customerId, null);
  await auditBy(sql, actor, 'send', 'nps', customerId);
  return r;
}

/** Dagligt jobb: enkät till kunder vars faktura betalades för X dagar sedan och som inte fått en enkät nyligen */
export async function sendDue() {
  let n = 0;
  const due = await sql<{ company_id: number; customer_id: number; invoice_id: number }[]>`
    SELECT DISTINCT ON (i.company_id, i.customer_id) i.company_id, i.customer_id, i.id AS invoice_id
    FROM invoices i JOIN nps_settings s ON s.company_id = i.company_id AND s.enabled JOIN customers c ON c.id = i.customer_id AND c.company_id = i.company_id AND c.email <> ''
    WHERE i.status = 'paid' AND i.paid_date = ${today()}::date - s.delay_days
      AND NOT EXISTS (SELECT 1 FROM nps_surveys x WHERE x.company_id = i.company_id AND x.customer_id = i.customer_id AND x.sent_at > now() - make_interval(days => s.min_days_between))
    ORDER BY i.company_id, i.customer_id, i.id DESC`;
  for (const d of due) await createSurvey(d.company_id, d.customer_id, d.invoice_id).then(() => n++, (e) => console.error('nps', d.company_id, e instanceof Error ? e.message : e));
  return n;
}

/** Publik svarssida: frågan och om enkäten redan är besvarad */
/** En enkätlänk kan besvaras i 60 dagar */
const ANSWER_DAYS = 60;

export async function publicSurvey(token: string) {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return null;
  const [s] = await sql<{ company: string; question: string | null; answered: boolean; expired: boolean }[]>`SELECT co.name AS company, ns.question, x.answered_at IS NOT NULL AS answered,
      x.sent_at < now() - make_interval(days => ${ANSWER_DAYS}) AS expired
    FROM nps_surveys x JOIN companies co ON co.id = x.company_id LEFT JOIN nps_settings ns ON ns.company_id = x.company_id WHERE x.token = ${token}`;
  if (!s) return null;
  return { company: s.company, question: s.question ?? 'Hur troligt är det att du skulle rekommendera oss till en vän eller kollega?', answered: s.answered, expired: s.expired };
}
export async function answer(token: string, input: Record<string, unknown>) {
  const score = Number(input.score);
  if (!Number.isInteger(score) || score < 0 || score > 10) throw new ValidationError('Välj ett betyg mellan 0 och 10');
  const r = await sql`UPDATE nps_surveys SET score = ${score}, comment = ${str(input, 'comment', { max: 2000 })}, answered_at = now() WHERE token = ${token} AND answered_at IS NULL
    AND sent_at >= now() - make_interval(days => ${ANSWER_DAYS}) RETURNING id`;
  if (!r.length) throw new ConflictError('Enkäten är redan besvarad eller finns inte');
}

export async function overview(companyId: number) {
  const s = await settings(companyId);
  const answers = await sql<{ id: number; customer_id: number; customer: string; score: number; comment: string; month: string; answered: string; followed_up_at: string | null; follow_up_note: string }[]>`
    SELECT x.id, x.customer_id, c.name AS customer, x.score, x.comment, to_char(x.answered_at,'YYYY-MM') AS month, to_char(x.answered_at,'YYYY-MM-DD') AS answered, to_char(x.followed_up_at,'YYYY-MM-DD') AS followed_up_at, x.follow_up_note
    FROM nps_surveys x JOIN customers c ON c.id = x.customer_id WHERE x.company_id = ${companyId} AND x.answered_at IS NOT NULL ORDER BY x.answered_at DESC`;
  const [{ sent }] = await sql<{ sent: number }[]>`SELECT count(*)::int AS sent FROM nps_surveys WHERE company_id = ${companyId}`;
  const yearAgo = new Date(Date.now() - 365 * 864e5).toISOString().slice(0, 10);
  const recent = answers.filter((a) => a.answered >= yearAgo);
  const perCustomer = [...new Set(answers.map((a) => a.customer_id))].map((id) => {
    const own = answers.filter((a) => a.customer_id === id);
    return { id, name: own[0].customer, answers: own.length, last: own[0].score, avg: Math.round(own.reduce((t, a) => t + a.score, 0) / own.length * 10) / 10 };
  }).sort((a, b) => a.last - b.last);
  const customers = await sql<{ id: number; name: string; email: string }[]>`SELECT id, name, email FROM customers WHERE company_id = ${companyId} AND email <> '' ORDER BY name`;
  return { settings: s, sent, answered: answers.length, nps: nps(recent.map((a) => a.score)), trend: byMonth(answers.map((a) => ({ month: a.month, score: a.score }))).slice(-12),
    detractors: answers.filter((a) => a.score <= 6 && !a.followed_up_at), followed: answers.filter((a) => a.followed_up_at).slice(0, 20), latest: answers.slice(0, 20), perCustomer, customers, mail: mailConfigured() };
}

export async function followUp(actor: Actor, id: number, input: Record<string, unknown>) {
  const r = await sql`UPDATE nps_surveys SET followed_up_at = now(), followed_up_by = ${actor.userId}, follow_up_note = ${str(input, 'note', { required: true, label: 'Anteckning', max: 1000 })}
    WHERE id = ${id} AND company_id = ${actor.companyId} AND answered_at IS NOT NULL RETURNING id`;
  if (!r.length) throw new NotFoundError('Svaret');
  await auditBy(sql, actor, 'follow_up', 'nps', id);
}

export async function saveSettings(actor: Actor, input: Record<string, unknown>) {
  const delay = Number(input.delay_days), between = Number(input.min_days_between);
  if (!Number.isInteger(delay) || delay < 0 || delay > 60 || !Number.isInteger(between) || between < 7 || between > 730) throw new ValidationError('Ogiltigt antal dagar');
  const row = { company_id: actor.companyId, enabled: input.enabled === 'on', delay_days: delay, min_days_between: between, question: str(input, 'question', { required: true, label: 'Fråga', max: 300 }) };
  await sql`INSERT INTO nps_settings ${sql(row)} ON CONFLICT (company_id) DO UPDATE SET enabled = EXCLUDED.enabled, delay_days = EXCLUDED.delay_days, min_days_between = EXCLUDED.min_days_between, question = EXCLUDED.question`;
}
