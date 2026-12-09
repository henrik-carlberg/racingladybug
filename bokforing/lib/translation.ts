// Översättningsbyrå. Uppdrag prissätts per ord eller per timme. Frilansande översättare är underkonsulter (4051, med eller utan moms).
// Tjänsten beskattas där köparen finns: svensk kund 25 %, näringsidkare i annat EU-land omvänd skattskyldighet (ruta 39),
// kund utanför EU utan svensk moms (ruta 40). Marginal per uppdrag och per språkpar. Ren logik, öre.
export const ACCOUNTS = { se: 3264, eu: 3265, world: 3266, freelance: 4051, receivable: 1510, vat25: 2611, inVat: 2641 } as const;
export const MARKETS = { se: 'Sverige', eu: 'EU-företag', world: 'Utanför EU' } as const;
export type Market = keyof typeof MARKETS;
export const UNITS = { word: 'ord', hour: 'timmar' } as const;
export type Unit = keyof typeof UNITS;
type L = { account: number; amount: number };
const nz = (l: L[]) => l.filter((x) => x.amount !== 0);
export const vatIn = (g: number, rate: number) => (rate ? Math.round(g * rate / (100 + rate)) : 0);

export const jobNet = (qty: number, unitPrice: number) => Math.round(qty * unitPrice);
export function invoiceLines(market: Market, net: number) {
  const vat = market === 'se' ? Math.round(net * 25 / 100) : 0;
  return { vat, lines: nz([{ account: ACCOUNTS.receivable, amount: net + vat }, { account: ACCOUNTS[market], amount: -net }, { account: ACCOUNTS.vat25, amount: -vat }]) };
}
export function freelanceLines(gross: number, rate: number, bank: number) {
  const vat = vatIn(gross, rate);
  return { vat, net: gross - vat, lines: nz([{ account: ACCOUNTS.freelance, amount: gross - vat }, { account: ACCOUNTS.inVat, amount: vat }, { account: bank, amount: -gross }]) };
}
/** Språkpar som "sv-en": två eller tre bokstäver per språk */
export function parsePair(s: string): string | null {
  const v = String(s).trim().toLowerCase().replace(/\s*(→|>|–|—)\s*/g, '-').replace(/\s+/g, '');
  return /^[a-z]{2,3}-[a-z]{2,3}$/.test(v) && v.slice(0, v.indexOf('-')) !== v.slice(v.indexOf('-') + 1) ? v : null;
}
export const marginPct = (net: number, cost: number) => (net > 0 ? Math.round((net - cost) * 1000 / net) / 10 : 0);
export { foreignVatNo } from './film';
