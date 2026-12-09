// Filmproduktion. Kostnader samlas per produktion som pågående arbete (1466). Produktionsstöd från Filminstitutet och regionala
// filmfonder är bidrag utan moms och hålls som skuld tills filmen levereras. Förköp från tv-bolag eller distributör är förskott med
// 25 % moms vid betalningen. Vid leverans kostnadsförs produktionen med avdrag för stödet och förköpen intäktsförs. Senare
// licensförsäljning: Sverige 25 %, företag i annat EU-land utan moms (ruta 39), utanför EU utan moms (ruta 40). Ren logik, öre.
export const ACCOUNTS = { wip: 1466, cost: 4046, support: 2836, presale: 2837, revenue: 3254, eu: 3255, world: 3256, surplus: 3257, receivable: 1510, vat25: 2611, inVat: 2641 } as const;
export const MARKETS = { se: 'Sverige', eu: 'Företag i annat EU-land', world: 'Utanför EU' } as const;
export type Market = keyof typeof MARKETS;
type L = { account: number; amount: number };
const nz = (l: L[]) => l.filter((x) => x.amount !== 0);

export function costLines(gross: number, rate: number, bank: number) {
  const vat = Math.round(gross * rate / (100 + rate));
  return { vat, net: gross - vat, lines: nz([{ account: ACCOUNTS.wip, amount: gross - vat }, { account: ACCOUNTS.inVat, amount: vat }, { account: bank, amount: -gross }]) };
}
export const supportLines = (amount: number, bank: number): L[] => nz([{ account: bank, amount }, { account: ACCOUNTS.support, amount: -amount }]);
export function presaleLines(gross: number, bank: number) {
  const vat = Math.round(gross * 20 / 100);
  return { vat, net: gross - vat, lines: nz([{ account: bank, amount: gross }, { account: ACCOUNTS.presale, amount: -(gross - vat) }, { account: ACCOUNTS.vat25, amount: -vat }]) };
}
/** Leverans: stödet nettas mot kostnaden (överskjutande stöd blir intäkt), resten kostnadsförs och förköpen intäktsförs */
export function deliveryLines({ cost, support, presale }: { cost: number; support: number; presale: number }) {
  const offset = Math.min(support, cost), expense = cost - offset, surplus = support - offset;
  return { expense, surplus, lines: nz([{ account: ACCOUNTS.support, amount: support }, { account: ACCOUNTS.wip, amount: -cost }, { account: ACCOUNTS.cost, amount: expense },
    { account: ACCOUNTS.surplus, amount: -surplus }, { account: ACCOUNTS.presale, amount: presale }, { account: ACCOUNTS.revenue, amount: -presale }]) };
}
export function saleLines(market: Market, net: number) {
  const vat = market === 'se' ? Math.round(net * 25 / 100) : 0;
  return { vat, lines: nz([{ account: ACCOUNTS.receivable, amount: net + vat }, { account: market === 'se' ? ACCOUNTS.revenue : market === 'eu' ? ACCOUNTS.eu : ACCOUNTS.world, amount: -net }, { account: ACCOUNTS.vat25, amount: -vat }]) };
}
/** Momsregistreringsnummer i ett annat EU-land: landskod och 2–12 tecken, inte svenskt */
export function foreignVatNo(s: string): string | null {
  const v = String(s).toUpperCase().replace(/[\s.-]/g, '');
  return /^(AT|BE|BG|CY|CZ|DE|DK|EE|EL|ES|FI|FR|HR|HU|IE|IT|LT|LU|LV|MT|NL|PL|PT|RO|SI|SK|XI)[0-9A-Z]{2,12}$/.test(v) ? v : null;
}
