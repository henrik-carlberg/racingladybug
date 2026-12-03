// Plattformsoperatörers rapportering (DAC7, KU90–KU93): uppgifter om säljare och ersättning per kvartal lämnas senast 31 januari året efter.
// Undantag enligt direktivet: säljare av varor med färre än 30 försäljningar och högst 2 000 euro i ersättning under året. Ren logik, öre.

export type Activity = 'goods' | 'services' | 'rental' | 'transport';
export const ACTIVITY_LABELS: Record<Activity, string> = { goods: 'Försäljning av varor', services: 'Personliga tjänster', rental: 'Uthyrning av fast egendom', transport: 'Uthyrning av transportmedel' };
export const EXEMPT_SALES = 30;
export const EXEMPT_EUR = 200000; // 2 000 euro i cent

export interface Sale { quarter: number; activity: Activity; consideration: number; fees: number; activities: number }
export interface Seller { name: string; entity: boolean; tin: string; vatNo: string; birthDate: string | null; address: string; iban: string }

export function sellerSummary(sales: Sale[], eurRate: number) {
  const q = [1, 2, 3, 4].map((n) => ({ quarter: n, consideration: 0, fees: 0, activities: 0 }));
  for (const s of sales) { const x = q[s.quarter - 1]; x.consideration += s.consideration; x.fees += s.fees; x.activities += s.activities; }
  const total = q.reduce((a, x) => a + x.consideration, 0);
  const count = q.reduce((a, x) => a + x.activities, 0);
  const onlyGoods = sales.length > 0 && sales.every((s) => s.activity === 'goods');
  const eurCents = eurRate > 0 ? Math.round(total / eurRate) : 0;
  const exempt = onlyGoods && count < EXEMPT_SALES && eurCents <= EXEMPT_EUR;
  return { quarters: q, total, count, eurCents, exempt };
}

/** Uppgifter som saknas för att säljaren ska kunna rapporteras */
export function missingData(s: Seller): string[] {
  const m: string[] = [];
  if (!s.tin.trim()) m.push(s.entity ? 'Organisationsnummer/TIN' : 'Personnummer/TIN');
  if (!s.entity && !s.birthDate) m.push('Födelsedatum');
  if (!s.address.trim()) m.push('Adress');
  if (!s.iban.trim()) m.push('Bankkonto');
  if (s.entity && !s.vatNo.trim()) m.push('Momsregistreringsnummer');
  return m;
}

export const reportDeadline = (year: number) => `${year + 1}-01-31`;
