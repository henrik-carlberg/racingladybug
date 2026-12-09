import 'server-only';
import { sql, type Tx } from '@/lib/db';
import { totals, reverseLines, type Line } from '@/lib/ledger-lines';
import { auditBy } from './audit';
import { emit } from './events';
import type { Actor } from '@/lib/services/actor';

import { BookkeepingError } from '@/lib/errors';
export { BookkeepingError };

export interface FiscalYear { id: number; start_date: string; end_date: string; closed: boolean }

export async function fiscalYears(companyId: number): Promise<FiscalYear[]> {
  return sql<FiscalYear[]>`
    SELECT id, to_char(start_date,'YYYY-MM-DD') AS start_date, to_char(end_date,'YYYY-MM-DD') AS end_date, closed
    FROM fiscal_years WHERE company_id = ${companyId} ORDER BY start_date DESC`;
}

export async function fiscalYearFor(db: Tx | typeof sql, companyId: number, date: string): Promise<FiscalYear | null> {
  const r = await db<FiscalYear[]>`
    SELECT id, to_char(start_date,'YYYY-MM-DD') AS start_date, to_char(end_date,'YYYY-MM-DD') AS end_date, closed
    FROM fiscal_years WHERE company_id = ${companyId} AND ${date}::date BETWEEN start_date AND end_date`;
  return r[0] ?? null;
}

export interface VoucherInput {
  actor: Actor;
  date: string;
  description: string;
  lines: Line[];
  series?: string;
  sourceType?: string;
  sourceId?: number | null;
  correctsId?: number | null;
}

/**
 * Bokför en verifikation. Kontrollerar balans, konton, räkenskapsår och periodlås,
 * och tilldelar nästa löpnummer i serien (utan luckor).
 */
export async function createVoucher(tx: Tx, v: VoucherInput): Promise<{ id: number; number: number; series: string }> {
  const companyId = v.actor.companyId;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v.date)) throw new BookkeepingError('Ogiltigt datum');
  if (!v.description.trim()) throw new BookkeepingError('Verifikationstext saknas');
  const lines = v.lines.filter((l) => l.debit !== 0 || l.credit !== 0);
  const t = totals(lines);
  if (!t.balanced) throw new BookkeepingError(`Verifikationen balanserar inte (debet ${t.debit / 100}, kredit ${t.credit / 100})`);
  for (const l of lines) {
    if (l.debit < 0 || l.credit < 0) throw new BookkeepingError('Negativa belopp är inte tillåtna');
    if (!Number.isInteger(l.debit) || !Number.isInteger(l.credit)) throw new BookkeepingError('Belopp måste anges i hela ören');
  }

  const [company] = await tx<{ locked_until: string | null }[]>`
    SELECT to_char(locked_until,'YYYY-MM-DD') AS locked_until FROM companies WHERE id = ${companyId} FOR UPDATE`;
  if (company.locked_until && v.date <= company.locked_until) {
    throw new BookkeepingError(`Perioden är låst till och med ${company.locked_until}`);
  }
  const fy = await fiscalYearFor(tx, companyId, v.date);
  if (!fy) throw new BookkeepingError(`Inget räkenskapsår omfattar ${v.date}. Lägg upp räkenskapsåret under Inställningar.`);
  if (fy.closed) throw new BookkeepingError('Räkenskapsåret är stängt');

  const numbers = [...new Set(lines.map((l) => l.account))];
  const existing = await tx<{ number: number }[]>`
    SELECT number FROM accounts WHERE company_id = ${companyId} AND number IN ${tx(numbers)} AND active`;
  const missing = numbers.filter((n) => !existing.some((e) => e.number === n));
  if (missing.length) throw new BookkeepingError(`Kontot ${missing.join(', ')} finns inte eller är inaktivt i kontoplanen`);

  const series = v.series ?? 'A';
  const [{ next }] = await tx<{ next: number }[]>`
    SELECT COALESCE(MAX(number), 0) + 1 AS next FROM vouchers
    WHERE company_id = ${companyId} AND fiscal_year_id = ${fy.id} AND series = ${series}`;
  const [row] = await tx<{ id: number }[]>`
    INSERT INTO vouchers (company_id, fiscal_year_id, series, number, date, description, source_type, source_id, corrects_id, created_by, api_key_id)
    VALUES (${companyId}, ${fy.id}, ${series}, ${next}, ${v.date}, ${v.description.trim()}, ${v.sourceType ?? 'manual'},
            ${v.sourceId ?? null}, ${v.correctsId ?? null}, ${v.actor.userId}, ${v.actor.apiKeyId})
    RETURNING id`;
  // Kostnadsställen och projekt måste tillhöra bolaget
  const cc = [...new Set(lines.map((l) => l.costCenterId).filter((x): x is number => !!x))];
  if (cc.length && (await tx`SELECT id FROM cost_centers WHERE company_id = ${companyId} AND id IN ${tx(cc)}`).length !== cc.length) throw new BookkeepingError('Okänt kostnadsställe');
  const pr = [...new Set(lines.map((l) => l.projectId).filter((x): x is number => !!x))];
  if (pr.length && (await tx`SELECT id FROM projects WHERE company_id = ${companyId} AND id IN ${tx(pr)}`).length !== pr.length) throw new BookkeepingError('Okänt projekt');
  await tx`INSERT INTO voucher_lines ${tx(
    lines.map((l) => ({ voucher_id: row.id, account_number: l.account, debit: l.debit, credit: l.credit, description: l.description ?? '',
      cost_center_id: l.costCenterId ?? null, project_id: l.projectId ?? null })),
  )}`;
  await auditBy(tx, v.actor, 'create', 'voucher', row.id, { series, number: next, date: v.date });
  await emit(tx, companyId, 'voucher.created', {
    id: row.id, object: 'voucher', series, number: next, date: v.date, description: v.description.trim(),
    source_type: v.sourceType ?? 'manual', source_id: v.sourceId ?? null, corrects_id: v.correctsId ?? null,
    lines: lines.map((l) => ({ account: l.account, debit: l.debit, credit: l.credit, description: l.description ?? '', cost_center_id: l.costCenterId ?? null, project_id: l.projectId ?? null })),
  });
  return { id: row.id, number: next, series };
}

export async function voucherLines(db: Tx | typeof sql, voucherId: number): Promise<Line[]> {
  const rows = await db<{ account_number: number; debit: number; credit: number; description: string; cost_center_id: number | null; project_id: number | null }[]>`
    SELECT account_number, debit, credit, description, cost_center_id, project_id FROM voucher_lines WHERE voucher_id = ${voucherId} ORDER BY id`;
  return rows.map((r) => ({ account: r.account_number, debit: r.debit, credit: r.credit, description: r.description, costCenterId: r.cost_center_id, projectId: r.project_id }));
}

/** Rättelseverifikation (BFL 5 kap 5 §): ny verifikation med omvända belopp som hänvisar till originalet. */
const SUBLEDGER_SOURCES = new Set(['joinery_advance', 'joinery_purchase', 'joinery_issue', 'joinery_work', 'joinery_waste', 'joinery_delivery', 'studio_package', 'studio_session', 'studio_sponsor', 'studio_publish', 'studio_cost', 'translation_cost', 'translation_invoice', 'padel_booking', 'padel_day', 'padel_member', 'padel_recognition', 'padel_card', 'bike_day', 'bike_buy', 'bike_depreciation', 'bike_rental', 'bike_return', 'fuel_day', 'fuel_settlement', 'fuel_card', 'fuel_wash', 'music_gig', 'music_paid', 'music_royalty', 'music_merch', 'music_tour_cost', 'film_cost', 'film_support', 'film_presale', 'film_delivery', 'film_sale', 'experience_booking', 'experience_play', 'experience_cancel', 'experience_voucher', 'experience_expiry', 'experience_package', 'kennel_dog', 'kennel_depreciation', 'kennel_retire', 'kennel_cost', 'kennel_deposit', 'kennel_refund', 'kennel_sale', 'salon_day', 'salon_tips', 'salon_noshow', 'salon_purchase', 'salon_count', 'salon_chair', 'charging_direct', 'charging_roaming', 'charging_electricity', 'charging_invest', 'charging_grant', 'charging_subscription', 'charging_recognition', 'distillery_cost', 'distillery_bottle', 'distillery_sale', 'distillery_tax', 'massage_treatment', 'massage_card', 'massage_clip', 'massage_expiry', 'massage_settlement', 'foodtruck_day', 'foodtruck_fee', 'foodtruck_purchase', 'foodtruck_waste', 'foodtruck_count', 'jeweller_deposit', 'jeweller_repair', 'jeweller_purchase', 'jeweller_sale', 'winery_cost', 'winery_bottle', 'winery_sale', 'winery_tax', 'nursery_cost', 'nursery_waste', 'nursery_deposit', 'nursery_delivery', 'nursery_planting', 'tailor_deposit', 'tailor_fabric', 'tailor_delivery', 'tailor_uncollected', 'tailor_surplus', 'bowling_visit', 'bowling_league', 'bowling_recognition', 'tyre_storage', 'tyre_recognition', 'tyre_change', 'rental_deposit', 'rental_return', 'rental_insurer', 'dental_lab_provision', 'dental_lab_remake', 'dental_lab_statement', 'dental_lab_release', 'scrapyard_purchase', 'scrapyard_fee', 'scrapyard_scrap', 'scrapyard_part', 'coffee_lot', 'coffee_sale', 'grave_contract', 'grave_recognition', 'grave_planting', 'dairy_milk', 'dairy_batch', 'dairy_writedown', 'dairy_sale', 'security_assignment', 'security_monitoring', 'towing_job', 'towing_insurer', 'towing_storage', 'locksmith_job', 'glazier_job', 'glazier_insurer', 'arts_payment', 'arts_recognition', 'arts_tickets', 'fish_note', 'fish_cost', 'sawmill_timber', 'sawmill_sale', 'cabin_stay', 'cabin_deposit', 'repair_collect', 'repair_unclaimed', 'bee_cost', 'bee_sale', 'cw_rent', 'cw_meeting', 'cw_cost', 'chimney_job', 'conf_deposit', 'conf_invoice', 'ski_day', 'ski_pass', 'ski_recognition', 'ski_snow', 'fun_day', 'fun_party', 'fun_card', 'fun_card_recognition', 'media_ad', 'media_sponsor', 'media_publish', 'media_fee', 'rc_purchase', 'rc_sale', 'mv_job', 'mv_storage', 'mv_storage_paid', 'mv_damage', 'mv_damage_settle', 'gd_job', 'gd_contract', 'gd_contract_paid', 'gd_recognition', 'gd_callout', 'bus_trip', 'bus_contract', 'bus_cost', 'gs_capitalization', 'gs_amortization', 'gs_payout', 'tt_deposit', 'tt_session', 'tt_noshow', 'tt_sale', 'tt_chair', 'brew_cost', 'brew_package', 'brew_sale', 'brew_tax', 'brew_pant', 'inst_invoice', 'inst_wip', 'ride_term_fee', 'ride_term_paid', 'ride_term_recognize', 'ride_livery', 'ride_livery_paid', 'ride_feed', 'arch_invoice', 'arch_recognize', 'cat_deposit', 'cat_cost', 'cat_invoice', 'cat_loss', 'photo_deposit', 'photo_delivery', 'photo_licence', 'photo_licence_recognize', 'photo_sale', 'golf_membership', 'golf_member_paid', 'golf_season', 'golf_day', 'haul_invoice', 'haul_cost', 'haul_damage', 'haul_damage_settle', 'realtor_deposit', 'realtor_close', 'realtor_refund', 'print_paper', 'print_delivery', 'dental_treatment', 'dental_fk_payment', 'dental_frisk', 'dental_frisk_recognize', 'workshop_parts', 'workshop_delivery', 'florist_day', 'florist_network_order', 'florist_settlement', 'florist_waste', 'bakery_day', 'bakery_invoice', 'bakery_deposit', 'bakery_pickup', 'bakery_no_show', 'cleaning_invoice', 'cleaning_rut_paid', 'cleaning_material', 'optic_sale', 'optic_subsidy', 'optic_lens_sub', 'optic_lens_delivery', 'book_trade_invoice', 'book_return', 'book_reserve_review', 'laundry_prepay', 'laundry_pickup', 'laundry_forfeit', 'laundry_rental', 'grocery_day', 'grocery_settlement', 'boarding_stay', 'boarding_card', 'boarding_card_use', 'boarding_invoice', 'book_store_day', 'berth_lease', 'berth_payment', 'berth_periodize', 'berth_deposit', 'marina_queue', 'gym_membership', 'gym_recognize', 'gym_refund', 'gym_pt', 'gym_pt_use', 'camp_booking', 'camp_recognize', 'camp_cancel', 'camp_power', 'vet_visit', 'vet_payment', 'vet_denied', 'cinema_screening', 'cinema_settlement', 'parking_day', 'parking_permit', 'parking_permit_recognize', 'parking_fine', 'parking_fine_paid', 'parking_fine_writeoff', 'parking_rent', 'tax_audit', 'interest_swap', 'ip_right', 'penalty', 'insurance_policy', 'termination', 'event', 'trade_finance', 'share_instrument', 'booking', 'farming', 'power', 'commission_sale', 'franchise', 'loyalty', 'packaging', 'client_funds', 'cash_pool', 'vehicle_log', 'damage_claim', 'excise', 'dispute_settlement', 'profit_share', 'supplier_prepayment', 'rebate', 'consignment', 'payment_order', 'supplier_credit', 'debt_settlement', 'cash_count', 'ef_pension', 'staff_event', 'gift_card', 'customer_outlay', 'garnishment', 'sponsorship', 'asset_activation', 'forest', 'vmb', 'royalty', 'employee_loan', 'liquidation', 'offset', 'direct_pension', 'foreign_dividend', 'fx_forward', 'business_acquisition', 'board_fee', 'insurance', 'replacement_fund', 'property_sale', 'owner_loan', 'sick_pay_claim', 'merger', 'fou_deduction', 'property_tax', 'production', 'vat_correction', 'bad_debt_undo', 'security_undo', 'provision', 'conversion', 'bad_debt', 'bad_debt_recovery', 'security_trade', 'security_valuation', 'coop_insats', 'coop_refund', 'foundation_grant', 'retention', 'retention_release', 'capital_insurance', 'shareholder_contribution']);

export async function reverseVoucher(tx: Tx, actor: Actor, voucherId: number, date: string, reason: string) {
  const companyId = actor.companyId;
  const [orig] = await tx<{ id: number; series: string; number: number; description: string; source_type: string | null }[]>`
    SELECT id, series, number, description, source_type FROM vouchers WHERE id = ${voucherId} AND company_id = ${companyId}`;
  if (!orig) throw new BookkeepingError('Verifikationen finns inte');
  // Verifikationer som hör till en underreskontra (insatser, återbäring, stiftelsebidrag, innehållna belopp) rättas där –
  // en fristående rättelse skulle göra reskontran och bokföringen osams
  if (orig.source_type && SUBLEDGER_SOURCES.has(orig.source_type)) throw new BookkeepingError('Verifikationen hör till en reskontra (t.ex. kundförluster, insatser, bidrag eller innehållna belopp) och rättas där, inte här');
  // En momsavräkning som redan har rättats får inte makuleras – då skulle rättelsen räknas en gång till vid nästa avräkning
  if (orig.source_type === 'vat') {
    const [c] = await tx`SELECT 1 FROM vat_declarations d JOIN vouchers v ON v.id = ${voucherId}
      WHERE d.company_id = ${companyId} AND d.kind = 'correction' AND d.period_to = v.date LIMIT 1`;
    if (c) throw new BookkeepingError('Momsavräkningen för perioden har rättats och kan inte makuleras – gör en ny rättelse i momsrapporten i stället');
  }
  // En rättelse av en reskontraverifikation får inte heller makuleras fristående (då blir reskontran och bokföringen osams)
  if (orig.source_type === 'reversal') {
    const [o] = await tx<{ source_type: string | null }[]>`SELECT o.source_type FROM vouchers v JOIN vouchers o ON o.id = v.corrects_id WHERE v.id = ${voucherId}`;
    if (o?.source_type && SUBLEDGER_SOURCES.has(o.source_type)) throw new BookkeepingError('Rättelsen hör till en reskontra och kan inte makuleras här');
  }
  // Ett inköp som har aktiverats till anläggningsregistret rättas inte fristående (då finns tillgången kvar utan kostnad)
  const [act] = await tx`SELECT 1 FROM small_asset_reviews WHERE voucher_id = ${voucherId} AND decision = 'activated'`;
  if (act) throw new BookkeepingError('Inköpet är aktiverat i anläggningsregistret – avyttra eller utrangera tillgången i stället');
  const already = await tx`SELECT 1 FROM vouchers WHERE corrects_id = ${voucherId} AND source_type = 'reversal'`;
  if (already.length) throw new BookkeepingError('Verifikationen är redan makulerad med en rättelse');
  const lines = reverseLines(await voucherLines(tx, voucherId));
  return createVoucher(tx, {
    actor, date,
    description: `Rättelse av ${orig.series}${orig.number}: ${reason || orig.description}`,
    lines, sourceType: 'reversal', correctsId: orig.id,
  });
}

/** Saldo (debet − kredit) per konto för ett datumintervall. */
export async function accountSums(companyId: number, from: string, to: string, opts: { excludeVatSettlements?: boolean } = {}): Promise<Map<number, number>> {
  // Momsavräkningar (och rättelser av dem) exkluderas i momsrapporten så att periodens moms syns även efter avräkning
  const rows = await sql<{ account_number: number; balance: number }[]>`
    SELECT l.account_number, SUM(l.debit - l.credit)::bigint AS balance
    FROM voucher_lines l JOIN vouchers v ON v.id = l.voucher_id
    WHERE v.company_id = ${companyId} AND v.date BETWEEN ${from} AND ${to}
      AND v.source_type IS DISTINCT FROM 'opening_balance'
      ${opts.excludeVatSettlements ? sql`AND COALESCE(v.source_type, '') NOT IN ('vat', 'vat_correction')
        AND NOT (v.source_type = 'reversal' AND EXISTS (SELECT 1 FROM vouchers o WHERE o.id = v.corrects_id AND o.source_type IN ('vat', 'vat_correction')))` : sql``}
    GROUP BY l.account_number`;
  return new Map(rows.map((r) => [r.account_number, r.balance]));
}

/**
 * Balanskontonas ingående saldo vid ett datum = summan av alla tidigare transaktioner,
 * plus en verifikation för ingående balanser (source_type 'opening_balance') daterad på dagen.
 * Sådana verifikationer räknas aldrig som rörelser i perioden (se accountSums).
 */
export async function openingBalances(companyId: number, before: string): Promise<Map<number, number>> {
  const rows = await sql<{ account_number: number; balance: number }[]>`
    SELECT l.account_number, SUM(l.debit - l.credit)::bigint AS balance
    FROM voucher_lines l JOIN vouchers v ON v.id = l.voucher_id
    WHERE v.company_id = ${companyId} AND l.account_number < 3000
      AND (v.date < ${before} OR (v.source_type = 'opening_balance' AND v.date = ${before}))
    GROUP BY l.account_number`;
  // Tidigare års resultat förs till eget kapital (2099 för AB / 2019 för EF) vid årsskiftet
  const result = await sql<{ balance: number }[]>`
    SELECT COALESCE(SUM(l.debit - l.credit), 0)::bigint AS balance
    FROM voucher_lines l JOIN vouchers v ON v.id = l.voucher_id
    WHERE v.company_id = ${companyId} AND v.date < ${before} AND l.account_number >= 3000`;
  const m = new Map(rows.map((r) => [r.account_number, r.balance]));
  if (result[0].balance) {
    const [c] = await sql<{ company_type: string }[]>`SELECT company_type FROM companies WHERE id = ${companyId}`;
    const eq = c.company_type === 'AB' ? 2098 : 2019;
    m.set(eq, (m.get(eq) ?? 0) + result[0].balance);
  }
  return m;
}
