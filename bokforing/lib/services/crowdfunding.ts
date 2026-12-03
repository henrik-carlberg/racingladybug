import 'server-only';
import { sql } from '@/lib/db';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors';
import { auditBy } from '@/lib/server/audit';
import { createVoucher } from '@/lib/server/ledger';
import { fromSigned } from '@/lib/ledger-lines';
import { parseAmount } from '@/lib/money';
import { today } from '@/lib/format';
import { ACCOUNTS, INCOME_ACCOUNT, KIND_LABELS, loanPlan, settlementLines, type Kind } from '@/lib/crowdfunding';
import { PREMIUM_FUND, SHARE_CAPITAL } from '@/lib/share-instruments';
import { date, int, optInt, str } from './input';
import type { Actor } from './actor';

type Campaign = { id: number; name: string; platform: string; kind: Kind; vat_rate: number; goal: number; ends_on: string; interest_pct: number; term_months: number; quota_value: number };
type Settlement = { campaign_id: number; raised: number; fee: number; fee_vat: number; payout: number; shares: number; paid_on: string; voucher_id: number | null; delivered_on: string | null };

export async function overview(companyId: number) {
  const [camps, sets] = await Promise.all([
    sql<Campaign[]>`SELECT id, name, platform, kind, vat_rate, goal::float8 AS goal, to_char(ends_on,'YYYY-MM-DD') AS ends_on, interest_pct::float8 AS interest_pct, term_months, quota_value::float8 AS quota_value
      FROM crowd_campaigns WHERE company_id = ${companyId} ORDER BY ends_on DESC, id DESC`,
    sql<Settlement[]>`SELECT campaign_id, raised::float8 AS raised, fee::float8 AS fee, fee_vat::float8 AS fee_vat, payout::float8 AS payout, shares, to_char(paid_on,'YYYY-MM-DD') AS paid_on, voucher_id,
        to_char(delivered_on,'YYYY-MM-DD') AS delivered_on FROM crowd_settlements WHERE company_id = ${companyId}`,
  ]);
  const t = today();
  return {
    campaigns: camps.map((c) => {
      const s = sets.find((x) => x.campaign_id === c.id) ?? null;
      return { ...c, label: KIND_LABELS[c.kind], s, pct: s && c.goal ? Math.round((s.raised / c.goal) * 1000) / 10 : null, plan: c.kind === 'loan' && s ? loanPlan(s.raised, c.term_months, c.interest_pct) : [],
        pending: !s && c.ends_on <= t, undelivered: c.kind === 'reward' && !!s && !s.delivered_on };
    }),
  };
}

export async function addCampaign(actor: Actor, input: Record<string, unknown>) {
  const name = str(input, 'name', { required: true, label: 'Kampanj', max: 200 });
  const platform = str(input, 'platform', { required: true, label: 'Plattform', max: 100 });
  const kind = str(input, 'kind') as Kind;
  if (!['reward', 'donation', 'loan', 'equity'].includes(kind)) throw new ValidationError('Välj typ av kampanj');
  const rate = optInt(input, 'vat_rate', 'Momssats') ?? 25;
  if (![0, 6, 12, 25].includes(rate)) throw new ValidationError('Momssats 0, 6, 12 eller 25 %');
  const goal = parseAmount(str(input, 'goal') || '0') ?? 0;
  const ends = date(input, 'ends_on', 'Slutar');
  const interest = Number(String(input.interest_pct ?? '0').replace(',', '.'));
  const term = optInt(input, 'term_months', 'Löptid') ?? 0;
  const quota = parseAmount(str(input, 'quota_value') || '0') ?? 0;
  if (kind === 'loan' && (term <= 0 || term > 600 || !Number.isFinite(interest) || interest < 0 || interest > 50)) throw new ValidationError('Ange lånets ränta och löptid i månader');
  if (kind === 'equity' && quota <= 0) throw new ValidationError('Ange aktiernas kvotvärde');
  const [r] = await sql<{ id: number }[]>`INSERT INTO crowd_campaigns (company_id, name, platform, kind, vat_rate, goal, ends_on, interest_pct, term_months, quota_value)
    VALUES (${actor.companyId}, ${name}, ${platform}, ${kind}, ${kind === 'reward' ? rate : 0}, ${goal}, ${ends}, ${kind === 'loan' ? interest : 0}, ${kind === 'loan' ? term : 0}, ${kind === 'equity' ? quota : 0}) RETURNING id`;
  await auditBy(sql, actor, 'create', 'crowd_campaign', r.id, { kind, goal });
}

/** Plattformens utbetalning: insamlat minus avgift, bokförs efter kampanjens typ */
export async function settle(actor: Actor, id: number, input: Record<string, unknown>) {
  const raised = parseAmount(str(input, 'raised'));
  if (raised == null || raised <= 0) throw new ValidationError('Ange insamlat belopp');
  const fee = parseAmount(str(input, 'fee') || '0'), feeVat = parseAmount(str(input, 'fee_vat') || '0');
  if (fee == null || feeVat == null || fee < 0 || feeVat < 0 || feeVat > fee) throw new ValidationError('Ogiltig avgift eller moms på avgiften');
  const shares = optInt(input, 'shares', 'Antal aktier') ?? 0;
  if (shares < 0 || shares > 1e9) throw new ValidationError('Orimligt antal aktier');
  const paid = date(input, 'paid_on', 'Utbetalt');
  return sql.begin(async (tx) => {
    const [c] = await tx<Campaign[]>`SELECT id, name, platform, kind, vat_rate, quota_value::float8 AS quota_value FROM crowd_campaigns WHERE id = ${id} AND company_id = ${actor.companyId} FOR UPDATE`;
    if (!c) throw new NotFoundError('Kampanjen');
    const [dup] = await tx`SELECT 1 FROM crowd_settlements WHERE campaign_id = ${id}`;
    if (dup) throw new ConflictError('Kampanjen är redan avräknad');
    let r;
    try { r = settlementLines({ kind: c.kind, raised, fee, feeVat, vatRate: c.vat_rate, shares, quotaValue: c.quota_value }); }
    catch (e) { throw new ValidationError((e as Error).message); }
    const names: Record<number, string> = { [ACCOUNTS.fee]: 'Bank- och plattformsavgifter', [ACCOUNTS.feeVat]: 'Ingående moms', [ACCOUNTS.donation]: 'Övriga ersättningar och intäkter (gåvor)', [ACCOUNTS.loan]: 'Övriga långfristiga skulder (gräsrotslån)',
      [SHARE_CAPITAL]: 'Aktiekapital', [PREMIUM_FUND]: 'Överkursfond', [INCOME_ACCOUNT[c.vat_rate]]: 'Försäljning (gräsrotsfinansiering)', 2611: 'Utgående moms 25 %', 2621: 'Utgående moms 12 %', 2631: 'Utgående moms 6 %' };
    for (const l of r.lines) if (names[l.account]) await tx`INSERT INTO accounts (company_id, number, name) VALUES (${actor.companyId}, ${l.account}, ${names[l.account]}) ON CONFLICT DO NOTHING`;
    const v = await createVoucher(tx, { actor, date: paid, description: `Gräsrotsfinansiering ${c.name} (${c.platform}) – ${KIND_LABELS[c.kind].toLowerCase()}`, lines: fromSigned(r.lines), sourceType: 'crowd_campaign', sourceId: id });
    await tx`INSERT INTO crowd_settlements (company_id, campaign_id, raised, fee, fee_vat, payout, shares, paid_on, voucher_id) VALUES (${actor.companyId}, ${id}, ${raised}, ${fee}, ${feeVat}, ${r.payout}, ${shares}, ${paid}, ${v.id})`;
    await auditBy(tx, actor, 'settle', 'crowd_campaign', id, { raised, fee });
    return { payout: r.payout, vat: r.vat, kind: c.kind };
  });
}

export async function markDelivered(actor: Actor, id: number, input: Record<string, unknown>) {
  const d = date(input, 'delivered_on', 'Levererat');
  const r = await sql`UPDATE crowd_settlements s SET delivered_on = ${d} FROM crowd_campaigns c WHERE s.campaign_id = c.id AND c.id = ${id} AND c.company_id = ${actor.companyId} AND c.kind = 'reward' AND s.delivered_on IS NULL RETURNING s.campaign_id`;
  if (!r.length) throw new ConflictError('Kampanjen är inte avräknad eller redan levererad');
  await auditBy(sql, actor, 'delivered', 'crowd_campaign', id, { date: d });
}

/** Att göra: avslutade kampanjer som inte avräknats mot plattformens utbetalning */
export async function todoCount(companyId: number) {
  const [{ n }] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM crowd_campaigns c WHERE c.company_id = ${companyId} AND c.ends_on <= ${today()}::date
    AND NOT EXISTS (SELECT 1 FROM crowd_settlements s WHERE s.campaign_id = c.id)`;
  return n;
}
