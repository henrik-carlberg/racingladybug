// Gravskötsel (ren logik). Belopp i öre.
// Gravskötselavtal betalas i förskott för 1–25 år (25 % moms) och bokförs som förutbetald intäkt. Intäkten förs över
// ett avtalsår i taget när året har gått. Säsongsplanteringar faktureras för sig med 25 % moms.
export const ACCOUNTS = { income: 3197, plantings: 3198, prepaid: 2491, vat25: 2611, receivable: 1510 } as const;
export const RENEW_DAYS = 60;

type L = { account: number; amount: number };
const nz = (l: L[]) => l.filter((x) => x.amount !== 0);
export const vat25In = (g: number) => Math.round(g * 20 / 100);

export function addMonths(d: string, n: number) {
  const [y, m, day] = d.split('-').map(Number); const dt = new Date(Date.UTC(y, m - 1 + n, day));
  if (dt.getUTCMonth() !== (((m - 1 + n) % 12) + 12) % 12) dt.setUTCDate(0);
  return dt.toISOString().slice(0, 10);
}
export const addYears = (d: string, n: number) => addMonths(d, n * 12);
/** Antal hela avtalsmånader som har gått vid datumet (högst avtalets längd) */
export const monthsElapsed = (start: string, years: number, on: string) => { let k = 0; while (k < years * 12 && addMonths(start, k + 1) <= on) k++; return k; };
/** Intäkt som totalt ska vara förd efter m avtalsmånader – linjärt, och hela beloppet när avtalet är slut */
export const cumulative = (net: number, years: number, m: number) => (m >= years * 12 ? net : Math.floor(net * m / (years * 12)));
export function paymentLines(gross: number, bank: number) {
  const vat = vat25In(gross);
  return { net: gross - vat, vat, lines: nz([{ account: bank, amount: gross }, { account: ACCOUNTS.prepaid, amount: -(gross - vat) }, { account: ACCOUNTS.vat25, amount: -vat }]) };
}
export const recognitionLines = (amount: number): L[] => nz([{ account: ACCOUNTS.prepaid, amount }, { account: ACCOUNTS.income, amount: -amount }]);
export function plantingLines(gross: number) {
  const vat = vat25In(gross);
  return { vat, lines: nz([{ account: ACCOUNTS.receivable, amount: gross }, { account: ACCOUNTS.plantings, amount: -(gross - vat) }, { account: ACCOUNTS.vat25, amount: -vat }]) };
}
