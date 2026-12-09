// Snickeri och möbeltillverkning. Kundorder med avtalat pris exkl. moms. Förskott beskattas när det tas emot (moms direkt, nettot som skuld 2841).
// Material köps in till lager (1471) och förs ut på order; egna timmar aktiveras på ordern (1468 mot 4050). Vid leverans faktureras resten,
// förskottet räknas av och orderns samlade kostnad förs till kostnad sålda order (4048). Svinn skrivs av från lagret. Ren logik, öre.
export const ACCOUNTS = { sales: 3261, wip: 1468, cogs: 4048, stock: 1471, waste: 4049, ownWork: 4050, advance: 2841, receivable: 1510, vat25: 2611, inVat: 2641 } as const;
type L = { account: number; amount: number };
const nz = (l: L[]) => l.filter((x) => x.amount !== 0);
export const vat25In = (g: number) => Math.round(g * 20 / 100);
export const vatIn = (g: number, rate: number) => (rate ? Math.round(g * rate / (100 + rate)) : 0);

/** Förskott från kunden: moms redovisas direkt, nettot är skuld till leveransen */
export function advanceLines(gross: number, bank: number) {
  const vat = vat25In(gross);
  return { vat, net: gross - vat, lines: nz([{ account: bank, amount: gross }, { account: ACCOUNTS.advance, amount: -(gross - vat) }, { account: ACCOUNTS.vat25, amount: -vat }]) };
}
/** Inköp av virke och beslag till lager */
export function purchaseLines(gross: number, rate: number, bank: number) {
  const vat = vatIn(gross, rate);
  return { vat, net: gross - vat, lines: nz([{ account: ACCOUNTS.stock, amount: gross - vat }, { account: ACCOUNTS.inVat, amount: vat }, { account: bank, amount: -gross }]) };
}
export const issueLines = (amount: number): L[] => nz([{ account: ACCOUNTS.wip, amount }, { account: ACCOUNTS.stock, amount: -amount }]);
export const workLines = (amount: number): L[] => nz([{ account: ACCOUNTS.wip, amount }, { account: ACCOUNTS.ownWork, amount: -amount }]);
export const wasteLines = (amount: number): L[] => nz([{ account: ACCOUNTS.waste, amount }, { account: ACCOUNTS.stock, amount: -amount }]);
/** Leverans: resten faktureras med moms, förskottet räknas av och orderns kostnad förs till kostnad sålda order */
export function deliveryLines({ price, advance, cost }: { price: number; advance: number; cost: number }) {
  if (advance > price) throw new Error('Förskottet är större än priset');
  const rest = price - advance, vat = Math.round(rest * 25 / 100);
  return { vat, invoice: rest + vat, margin: price - cost, lines: nz([{ account: ACCOUNTS.receivable, amount: rest + vat }, { account: ACCOUNTS.advance, amount: advance }, { account: ACCOUNTS.sales, amount: -price },
    { account: ACCOUNTS.vat25, amount: -vat }, { account: ACCOUNTS.cogs, amount: cost }, { account: ACCOUNTS.wip, amount: -cost }]) };
}
/** Timmar med en decimal, 0 < t ≤ 1000 */
export function parseHours(s: string): number | null {
  const v = Number(String(s).replace(/\s/g, '').replace(',', '.'));
  return Number.isFinite(v) && v > 0 && v <= 1000 ? Math.round(v * 10) / 10 : null;
}
export const hoursCost = (hours: number, rate: number) => Math.round(hours * rate);
