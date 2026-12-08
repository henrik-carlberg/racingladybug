// Dans- och musikskola (ren logik). Belopp i öre.
// Terminsavgifter (25 % moms) betalas i förskott och intäktsförs månadsvis över terminen. Syskonrabatt ges på avgiften.
// Biljetter till uppvisningar och konserter har 6 % moms.
export const ACCOUNTS = { course: 3191, tickets: 3192, prepaid: 2487, vat25: 2611, vat6: 2631 } as const;
export const SIBLING_PCT = 10;

type L = { account: number; amount: number };
const nz = (l: L[]) => l.filter((x) => x.amount !== 0);
export const vat25In = (g: number) => Math.round(g * 20 / 100);
export const vat6In = (g: number) => Math.round(g * 6 / 106);

export const feeOf = (fee: number, sibling: boolean) => (sibling ? fee - Math.round(fee * SIBLING_PCT / 100) : fee);
/** Månaderna (YYYY-MM) från startdatum till slutdatum */
export function termMonths(start: string, end: string) {
  const out: string[] = []; let [y, m] = start.slice(0, 7).split('-').map(Number); const last = end.slice(0, 7);
  for (let i = 0; i < 24; i++) { const s = `${y}-${String(m).padStart(2, '0')}`; if (s > last) break; out.push(s); m++; if (m > 12) { m = 1; y++; } }
  return out;
}
export function paymentLines(gross: number, bank: number) {
  const vat = vat25In(gross);
  return { net: gross - vat, vat, lines: nz([{ account: bank, amount: gross }, { account: ACCOUNTS.prepaid, amount: -(gross - vat) }, { account: ACCOUNTS.vat25, amount: -vat }]) };
}
export const recognitionLines = (amount: number): L[] => nz([{ account: ACCOUNTS.prepaid, amount }, { account: ACCOUNTS.course, amount: -amount }]);
export function ticketLines(gross: number, bank: number) {
  const vat = vat6In(gross);
  return { vat, lines: nz([{ account: bank, amount: gross }, { account: ACCOUNTS.tickets, amount: -(gross - vat) }, { account: ACCOUNTS.vat6, amount: -vat }]) };
}
