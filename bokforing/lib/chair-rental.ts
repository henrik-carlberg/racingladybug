// Hyrstol (ren logik). Belopp i öre. Uthyrning av stol med utrustning i salong är momspliktig tjänst (25 %).
export const VAT_PCT = 25;
export const ACCOUNTS = { receivable: 1510, income: 3041, vat: 2611, bank: 1930 } as const;
export const F_TAX_RECHECK_DAYS = 365;

export const QUESTIONS = [
  { key: 'fixed_hours', label: 'Salongen bestämmer arbetstiderna' },
  { key: 'salon_prices', label: 'Salongens prislista gäller' },
  { key: 'salon_checkout', label: 'Kunderna betalar i salongens kassa' },
  { key: 'salon_bookings', label: 'Salongen bokar kunderna' },
  { key: 'salon_tools', label: 'Salongen står för verktyg och produkter' },
] as const;
export type QuestionKey = typeof QUESTIONS[number]['key'];

/** Risk för att stolhyresgästen i själva verket är anställd (antal ja-svar) */
export function employmentRisk(a: Record<QuestionKey, boolean>): 'low' | 'medium' | 'high' {
  const n = QUESTIONS.filter((q) => a[q.key]).length;
  return n >= 3 ? 'high' : n >= 2 ? 'medium' : 'low';
}
export const RISK_LABELS = { low: 'Låg', medium: 'Förhöjd', high: 'Hög – kan vara anställning' } as const;

export function charge(net: number) { const vat = Math.round(net * VAT_PCT / 100); return { net, vat, total: net + vat }; }

/** Förfallodag: sista dagen i hyresmånaden */
export function dueOn(period: string) { const [y, m] = period.split('-').map(Number); return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10); }

/** F-skatten ska kontrolleras vid avtalet och därefter minst en gång om året */
export function fTaxStatus(t: { fTax: boolean; checkedOn: string | null }, today: string): 'ok' | 'missing' | 'recheck' {
  if (!t.fTax || !t.checkedOn) return 'missing';
  const age = (Date.parse(today) - Date.parse(t.checkedOn)) / 864e5;
  return age > F_TAX_RECHECK_DAYS ? 'recheck' : 'ok';
}

export const activeIn = (t: { startOn: string; endOn: string | null }, period: string) => t.startOn.slice(0, 7) <= period && (!t.endOn || t.endOn.slice(0, 7) >= period);
