import 'server-only';
import { sql } from '@/lib/db';
import { ValidationError } from '@/lib/errors';
import { auditBy } from '@/lib/server/audit';
import { sendMail } from '@/lib/server/mail';
import { today } from '@/lib/format';
import { parseAmount } from '@/lib/money';
import { APP_NAME } from '@/lib/brand';
import { breach, unrealized } from '@/lib/fx-alerts';
import type { Actor } from './actor';
import { fxBasis } from './fx-revaluation';

// Riksbankens dagliga mittkurser (SEK per en enhet) för valutor som noteras per styck. Andra valutor använder kursen under Valutaexponering.
const RIKSBANK_SERIES: Record<string, string> = { EUR: 'SEKEURPMI', USD: 'SEKUSDPMI', GBP: 'SEKGBPPMI', CHF: 'SEKCHFPMI' };
const ratesBase = () => (process.env.FX_RATES_URL || 'https://api.riksbank.se/swea/v1').replace(/\/$/, '');

/** Hämtar dagens kurser för valutorna (fel ignoreras – senast kända kurs används) */
export async function fetchRates(currencies: string[]) {
  let n = 0;
  for (const c of currencies) {
    const series = RIKSBANK_SERIES[c]; if (!series) continue;
    try {
      const r = await fetch(`${ratesBase()}/Observations/Latest/${series}`, { signal: AbortSignal.timeout(10000) });
      if (!r.ok) continue;
      const j = (await r.json()) as { date?: string; value?: number };
      if (!(Number(j.value) > 0) || !/^\d{4}-\d{2}-\d{2}$/.test(String(j.date))) continue;
      await sql`INSERT INTO fx_rates (currency, date, rate) VALUES (${c}, ${j.date!}, ${Number(j.value)}) ON CONFLICT (currency, date) DO UPDATE SET rate = EXCLUDED.rate`;
      n++;
    } catch { /* nästa valuta */ }
  }
  return n;
}

/** Aktuell kurs per valuta: senast hämtade kurs, annars kursen som angetts under Valutaexponering */
async function currentRates(companyId: number, currencies: string[]) {
  const fetched = await sql<{ currency: string; rate: number; date: string }[]>`SELECT DISTINCT ON (currency) currency, rate::float8 AS rate, to_char(date,'YYYY-MM-DD') AS date FROM fx_rates
    WHERE currency IN ${sql(currencies.length ? currencies : ['-'])} ORDER BY currency, date DESC`;
  const manual = await sql<{ currency: string; rate: number }[]>`SELECT currency, rate::float8 AS rate FROM fx_exposure_settings WHERE company_id = ${companyId} AND rate IS NOT NULL`;
  const rates: Record<string, number> = {}, source: Record<string, string> = {};
  for (const m of manual) { rates[m.currency] = m.rate; source[m.currency] = 'angiven kurs'; }
  for (const f of fetched) { rates[f.currency] = f.rate; source[f.currency] = `Riksbanken ${f.date}`; }
  return { rates, source };
}

export async function overview(companyId: number) {
  const basis = await fxBasis(companyId, today());
  const currencies = [...new Set(basis.items.map((i) => i.currency))];
  const { rates, source } = await currentRates(companyId, currencies);
  const u = unrealized(basis.items, rates);
  const settings = await sql<{ currency: string; limit_sek: number; email: boolean }[]>`SELECT currency, limit_sek::float8 AS limit_sek, email FROM fx_alert_settings WHERE company_id = ${companyId} ORDER BY currency`;
  const open = await sql<{ id: number; currency: string; loss: number; created_at: Date }[]>`SELECT id, currency, loss::float8 AS loss, created_at FROM fx_alert_events WHERE company_id = ${companyId} AND cleared_at IS NULL ORDER BY created_at DESC`;
  return { rows: u.rows.map((r) => ({ ...r, source: source[r.currency] ?? 'kurs saknas' })), total: u.total, settings, open, currencies };
}

/** Utvärderar gränserna: nya överskridanden ger larm (och e-post), förlust under gränsen häver larmet */
export async function evaluate(companyId: number) {
  const o = await overview(companyId);
  let triggered = 0;
  const mails: string[] = [];
  for (const s of o.settings) {
    const result = s.currency === 'ALL' ? o.total : o.rows.find((r) => r.currency === s.currency)?.result ?? 0;
    const hit = breach(result, s.limit_sek);
    const isOpen = o.open.find((e) => e.currency === s.currency);
    if (hit && !isOpen) {
      await sql`INSERT INTO fx_alert_events (company_id, currency, loss) VALUES (${companyId}, ${s.currency}, ${Math.round(-result)})`; triggered++;
      if (s.email) mails.push(`${s.currency === 'ALL' ? 'Alla valutor' : s.currency}: orealiserad kursförlust ${(Math.round(-result) / 100).toLocaleString('sv-SE')} kr (gräns ${(s.limit_sek / 100).toLocaleString('sv-SE')} kr)`);
    } else if (!hit && isOpen) await sql`UPDATE fx_alert_events SET cleared_at = now() WHERE id = ${isOpen.id}`;
  }
  if (mails.length) {
    const owners = await sql<{ email: string; company: string }[]>`SELECT u.email, c.name AS company FROM memberships mb JOIN users u ON u.id = mb.user_id JOIN companies c ON c.id = mb.company_id
      WHERE mb.company_id = ${companyId} AND mb.role = 'owner'`;
    for (const w of owners) await sendMail(w.email, `${APP_NAME}: valutakurslarm för ${w.company}`, `${mails.join('\n')}\n\nSe valutakurslarmen i ${APP_NAME}.`).catch(() => false);
  }
  return triggered;
}

/** Daglig körning: hämta kurser och utvärdera alla bolag med gränser */
export async function dailyAll() {
  const cur = await sql<{ currency: string }[]>`SELECT DISTINCT currency FROM invoices WHERE currency <> 'SEK' AND status = 'booked' UNION SELECT DISTINCT currency FROM supplier_invoices WHERE currency <> 'SEK' AND status <> 'paid'`;
  await fetchRates(cur.map((c) => c.currency));
  const cs = await sql<{ company_id: number }[]>`SELECT DISTINCT company_id FROM fx_alert_settings`;
  let n = 0;
  for (const c of cs) { try { n += await evaluate(c.company_id); } catch { /* nästa bolag */ } }
  return n;
}

export async function setLimit(actor: Actor, input: Record<string, unknown>) {
  const currency = String(input.currency ?? '').toUpperCase();
  if (!/^(ALL|[A-Z]{3})$/.test(currency)) throw new ValidationError('Välj valuta');
  const raw = String(input.limit ?? '').trim();
  if (!raw) { await sql`DELETE FROM fx_alert_settings WHERE company_id = ${actor.companyId} AND currency = ${currency}`; return; }
  const limit = parseAmount(raw);
  if (limit == null || limit <= 0) throw new ValidationError('Ange gränsen i kronor');
  await sql`INSERT INTO fx_alert_settings (company_id, currency, limit_sek, email) VALUES (${actor.companyId}, ${currency}, ${limit}, ${String(input.email ?? '') === 'on'})
    ON CONFLICT (company_id, currency) DO UPDATE SET limit_sek = EXCLUDED.limit_sek, email = EXCLUDED.email`;
  await auditBy(sql, actor, 'set', 'fx_alert', 0);
}
