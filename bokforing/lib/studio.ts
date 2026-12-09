// Inspelningsstudio och podd. Studiotimmar säljs styckvis (25 %) eller som förbetalda timpaket (skuld 2842 som intäktsförs per använd timme).
// Poddsponsring betalas i förväg per avsnitt: momsen redovisas vid betalningen och nettot intäktsförs när avsnittet publiceras.
// Produktionskostnader bokas per podd och ger resultat per podd. Ren logik, öre.
export const ACCOUNTS = { hours: 3262, sponsor: 3263, packages: 2842, sponsorDeferred: 2843, production: 4052, vat25: 2611, inVat: 2641 } as const;
type L = { account: number; amount: number };
const nz = (l: L[]) => l.filter((x) => x.amount !== 0);
export const vat25In = (g: number) => Math.round(g * 20 / 100);
export const vatIn = (g: number, rate: number) => (rate ? Math.round(g * rate / (100 + rate)) : 0);

/** Studiotimmar betalda direkt: timmar × timpris exkl. moms */
export function sessionLines(hours: number, rate: number, bank: number) {
  const net = Math.round(hours * rate), vat = Math.round(net * 25 / 100);
  return { net, vat, lines: nz([{ account: bank, amount: net + vat }, { account: ACCOUNTS.hours, amount: -net }, { account: ACCOUNTS.vat25, amount: -vat }]) };
}
/** Förbetalt timpaket eller sponsring: moms nu, nettot som skuld */
export function prepaidLines(gross: number, bank: number, deferred: number) {
  const vat = vat25In(gross);
  return { vat, net: gross - vat, lines: nz([{ account: bank, amount: gross }, { account: deferred, amount: -(gross - vat) }, { account: ACCOUNTS.vat25, amount: -vat }]) };
}
/** Värdet av använda timmar ur ett paket; när paketet tar slut tas resten */
export function packageValue(net: number, hours: number, used: number, take: number) {
  if (used + take >= hours) return net - Math.round(net * used / hours);
  return Math.round(net * (used + take) / hours) - Math.round(net * used / hours);
}
export const recognizeLines = (amount: number, deferred: number, revenue: number): L[] => nz([{ account: deferred, amount }, { account: revenue, amount: -amount }]);
export function costLines(gross: number, rate: number, bank: number) {
  const vat = vatIn(gross, rate);
  return { vat, net: gross - vat, lines: nz([{ account: ACCOUNTS.production, amount: gross - vat }, { account: ACCOUNTS.inVat, amount: vat }, { account: bank, amount: -gross }]) };
}
export function parseHours(s: string): number | null {
  const v = Number(String(s).replace(/\s/g, '').replace(',', '.'));
  return Number.isFinite(v) && v > 0 && v <= 1000 && Math.round(v * 2) === v * 2 ? v : null;
}
