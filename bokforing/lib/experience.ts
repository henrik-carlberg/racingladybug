// Escape room och upplevelser. Bokningar betalas i förskott: momsen (25 %) redovisas vid betalningen och nettot intäktsförs när
// gruppen spelat. Avbokning: avgiften behålls som intäkt, resten återbetalas med moms. Presentkort gäller bara upplevelser med känd
// moms (enfunktionsvoucher) – momsen redovisas vid försäljningen och kortet är skuld tills det används eller går ut efter 12 månader.
// Företagspaket delas på aktivitet (25 %) och mat (12 %). Ren logik, öre.
export const ACCOUNTS = { activity: 3258, food: 3259, deferred: 2838, voucher: 2839, receivable: 1510, vat25: 2611, vat12: 2621 } as const;
export const VOUCHER_MONTHS = 12;
type L = { account: number; amount: number };
const nz = (l: L[]) => l.filter((x) => x.amount !== 0);
export const vat25In = (g: number) => Math.round(g * 20 / 100);
export const vat12In = (g: number) => Math.round(g * 12 / 112);

/** Bokning betald med bank (moms nu) eller med presentkort (momsen redan redovisad – voucherNet är kortets nettodel) */
export function bookingLines(gross: number, bank: number, voucherNet?: number) {
  if (voucherNet != null) return { vat: 0, net: voucherNet, lines: nz([{ account: ACCOUNTS.voucher, amount: voucherNet }, { account: ACCOUNTS.deferred, amount: -voucherNet }]) };
  const vat = vat25In(gross);
  return { vat, net: gross - vat, lines: nz([{ account: bank, amount: gross }, { account: ACCOUNTS.deferred, amount: -(gross - vat) }, { account: ACCOUNTS.vat25, amount: -vat }]) };
}
export const playLines = (net: number): L[] => nz([{ account: ACCOUNTS.deferred, amount: net }, { account: ACCOUNTS.activity, amount: -net }]);
/** Avbokning med återbetalning: avgiften blir intäkt (med sin moms), återbetalningen minskar momsen */
export function cancelLines(gross: number, net: number, refund: number, bank: number) {
  if (refund > gross) throw new Error('Återbetalningen är större än betalningen');
  const rv = vat25In(refund);
  return { kept: net - (refund - rv), lines: nz([{ account: ACCOUNTS.deferred, amount: net }, { account: ACCOUNTS.vat25, amount: rv }, { account: bank, amount: -refund }, { account: ACCOUNTS.activity, amount: -(net - (refund - rv)) }]) };
}
/** Avbokning av presentkortsbokning: värdet går tillbaka till kortet */
export const returnToVoucherLines = (net: number): L[] => nz([{ account: ACCOUNTS.deferred, amount: net }, { account: ACCOUNTS.voucher, amount: -net }]);
export function voucherLines(gross: number, bank: number) {
  const vat = vat25In(gross);
  return { vat, net: gross - vat, lines: nz([{ account: bank, amount: gross }, { account: ACCOUNTS.voucher, amount: -(gross - vat) }, { account: ACCOUNTS.vat25, amount: -vat }]) };
}
/** Nettodelen av g kronor av ett kort med left kvar (brutto) och netLeft kvar (netto); sista delen tar resten */
export const voucherPart = (g: number, left: number, netLeft: number) => (g >= left ? netLeft : g - vat25In(g));
export const expireLines = (net: number): L[] => nz([{ account: ACCOUNTS.voucher, amount: net }, { account: ACCOUNTS.activity, amount: -net }]);
export function packageLines(activity: number, food: number) {
  const a = vat25In(activity), f = vat12In(food);
  return { vat: a + f, gross: activity + food, lines: nz([{ account: ACCOUNTS.receivable, amount: activity + food }, { account: ACCOUNTS.activity, amount: -(activity - a) }, { account: ACCOUNTS.food, amount: -(food - f) },
    { account: ACCOUNTS.vat25, amount: -a }, { account: ACCOUNTS.vat12, amount: -f }]) };
}
/** Beläggning i procent: spelade pass mot tillgängliga pass under days dagar */
export const utilisation = (played: number, slotsPerWeek: number, days: number) => { const cap = slotsPerWeek * days / 7; return cap > 0 ? Math.round(played / cap * 100) : 0; };
export const parseSlot = (s: string) => (/^([01]\d|2[0-3]):[0-5]\d$/.test(String(s).trim()) ? String(s).trim() : null);
const addMonthsIso = (iso: string, n: number) => { const [y, m, d] = iso.split('-').map(Number); const t = new Date(Date.UTC(y, m - 1 + n, 1)); const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
  return new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), Math.min(d, last))).toISOString().slice(0, 10); };
export const voucherExpires = (soldOn: string) => addMonthsIso(soldOn, VOUCHER_MONTHS);
