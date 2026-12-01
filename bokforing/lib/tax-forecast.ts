// Skatteprognos för aktiebolag och plan för fyllnadsinbetalning. Belopp i öre.
import { CORPORATE_TAX } from '@/lib/tax-planning';

export const FREE_AMOUNT = 3000000; // kostnadsränta från 13:e i andra månaden räknas bara på det som överstiger 30 000 kr

/** Helårsresultat: utfall hittills plus budget för resten av året, eller utfallet uppräknat om budget saknas */
export function forecast(o: { ytd: number; remainingBudget: number | null; monthsElapsed: number; monthsTotal: number; nonDeductible: number; pfondPct: number }) {
  const m = Math.min(Math.max(o.monthsElapsed, 1), o.monthsTotal);
  const rest = o.remainingBudget ?? Math.round(o.ytd / m * (o.monthsTotal - m));
  const profit = o.ytd + rest;
  const beforeFund = Math.max(0, profit + o.nonDeductible);
  const fund = Math.round(beforeFund * Math.min(25, Math.max(0, o.pfondPct)) / 100);
  const taxable = beforeFund - fund;
  return { rest, profit, fund, taxable, tax: Math.round(taxable * CORPORATE_TAX), method: o.remainingBudget == null ? 'extrapolated' as const : 'budget' as const };
}

const shift = (d: string, months: number, day: number) => {
  const [y, m] = d.split('-').map(Number);
  const t = y * 12 + (m - 1) + months;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
};
const days = (a: string, b: string) => Math.max(0, Math.round((Date.parse(b) - Date.parse(a)) / 864e5));

/** Plan för fyllnadsinbetalning: det som överstiger 30 000 kr senast den 12:e i andra månaden efter räkenskapsårets slut, resten senast den 3:e i femte månaden.
 *  Undviken kostnadsränta uppskattas med den låga räntan fram till ungefär när kvarskatten förfaller. */
export function topUp(o: { tax: number; paid: number; fyEnd: string; lowRatePct: number }) {
  const diff = o.tax - o.paid;
  if (diff <= 0) return { diff, payments: [], avoided: 0 };
  const first = shift(o.fyEnd, 2, 12), second = shift(o.fyEnd, 5, 3), due = shift(o.fyEnd, 11, 12);
  const big = Math.max(0, diff - FREE_AMOUNT), small = diff - big;
  const payments = [...(big > 0 ? [{ date: first, amount: big }] : []), ...(small > 0 ? [{ date: second, amount: small }] : [])];
  const avoided = Math.round(big * o.lowRatePct / 100 * days(first, due) / 365 + small * o.lowRatePct / 100 * days(second, due) / 365);
  return { diff, payments, avoided };
}
