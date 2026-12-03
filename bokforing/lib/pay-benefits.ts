// Skattepliktiga förmåner som räknas per månad och läggs på lönen. Ren logik, öre.
// Källor: Skatteverket (kostförmån, bostadsförmån, personalrabatter, sjukvårdsförsäkring, parkering, laddning). Kontrollera beloppen varje år.

// ---------- Kost ----------
/** Schablonvärden per dag: helt fri kost, lunch eller middag, frukost */
export const MEAL_RATES: Record<number, { full: number; lunch: number; breakfast: number }> = {
  2025: { full: 30500, lunch: 12200, breakfast: 6100 },
  2026: { full: 31000, lunch: 12400, breakfast: 6200 },
};
export function mealRates(year: number) {
  const ys = Object.keys(MEAL_RATES).map(Number).sort((a, b) => a - b);
  const y = ys.filter((x) => x <= year).pop() ?? ys[0];
  return MEAL_RATES[y];
}
/** Förmånsvärde för en månads fria måltider. Den anställdas egen betalning minskar värdet. */
export function mealValue(m: { fullDays: number; lunches: number; breakfasts: number; ownPayment: number }, year: number): { gross: number; value: number } {
  const r = mealRates(year);
  const gross = m.fullDays * r.full + m.lunches * r.lunch + m.breakfasts * r.breakfast;
  return { gross, value: Math.max(0, gross - m.ownPayment) };
}

// ---------- Gemensamt: del av månad ----------
const daysIn = (month: string) => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();
/** Andel av månaden inom [from, to] (to = null betyder tillsvidare) */
export function share(month: string, from: string, to: string | null): number {
  const d = daysIn(month);
  const first = `${month}-01`, last = `${month}-${String(d).padStart(2, '0')}`;
  if (from > last || (to != null && to < first)) return 0;
  const a = from > first ? Number(from.slice(8, 10)) : 1;
  const b = to != null && to < last ? Number(to.slice(8, 10)) : d;
  return b < a ? 0 : (b - a + 1) / d;
}

// ---------- Bostad ----------
/** Bostadsförmån för månaden: marknadshyran minus den anställdas hyra, för de dagar bostaden disponeras */
export function housingValue(h: { monthlyValue: number; ownPayment: number; from: string; to: string | null }, month: string): number {
  const s = share(month, h.from, h.to);
  return Math.max(0, Math.round((h.monthlyValue - h.ownPayment) * s));
}

// ---------- Personalrabatt ----------
/**
 * Personalrabatt är skattefri om den inte är större än den rabatt kunderna normalt får och priset inte understiger självkostnaden.
 * Förmånen är skillnaden mellan det pris kunderna betalar (efter kundrabatt) och det den anställda betalar.
 */
export function purchaseBenefit(p: { listPrice: number; customerDiscount: number; costPrice: number; paidPrice: number }): { customerPrice: number; benefit: number; belowCost: boolean } {
  const customerPrice = Math.round(p.listPrice * (1 - p.customerDiscount / 100));
  const benefit = Math.max(0, customerPrice - p.paidPrice);
  return { customerPrice, benefit, belowCost: p.costPrice > 0 && p.paidPrice < p.costPrice };
}

// ---------- Sjukvårdsförsäkring ----------
/** Förmånsvärdet för en privat sjukvårdsförsäkring är 60 % av premien */
export const HEALTH_SHARE = 60;
export function healthBenefit(yearlyPremium: number, month: string, joined: string, left: string | null, validFrom: string, validTo: string | null): number {
  const from = joined > validFrom ? joined : validFrom;
  const to = left == null ? validTo : validTo == null ? left : left < validTo ? left : validTo;
  const s = share(month, from, to);
  return Math.round(((yearlyPremium / 12) * s * HEALTH_SHARE) / 100);
}

// ---------- Parkering och laddning ----------
/** Fri parkering vid jobbet är förmån till marknadsvärdet, utom när egen bil behövs i tjänsten (minst 60 dagar eller 300 mil per år) */
export function parkingBenefit(p: { marketValue: number; ownPayment: number; businessNeed: boolean }): number {
  return p.businessNeed ? 0 : Math.max(0, p.marketValue - p.ownPayment);
}
/** Laddning av elbil på arbetsplatsen var skattefri till och med 30 juni 2026 */
export const CHARGING_TAXABLE_FROM = '2026-07-01';
export function chargingBenefit(sessions: { chargedOn: string; kwh: number; pricePerKwh: number }[], month: string): { kwh: number; value: number; taxFree: number } {
  let kwh = 0, value = 0, taxFree = 0;
  for (const s of sessions) {
    if (s.chargedOn.slice(0, 7) !== month) continue;
    const v = Math.round(s.kwh * s.pricePerKwh);
    if (s.chargedOn < CHARGING_TAXABLE_FROM) taxFree += v;
    else { kwh += s.kwh; value += v; }
  }
  return { kwh: Math.round(kwh * 100) / 100, value, taxFree };
}
