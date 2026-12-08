// Kafferosteri (ren logik). Belopp i öre, vikt i kilo.
// Råkaffe från ett annat EU-land är ett unionsinternt förvärv av livsmedel: köparen redovisar 12 % moms (ruta 20 och 31)
// och drar av den som ingående moms. Svenskt råkaffe köps med 12 % moms. Rostat kaffe säljs med 12 % moms.
export const ACCOUNTS = { euGoods: 4516, seGoods: 4027, rcOut12: 2624, rcIn: 2645, inVat: 2641, sales: 3196, vat12: 2621, receivable: 1510 } as const;
export const SUPPLIERS = { eu: 'Leverantör i annat EU-land', se: 'Svensk leverantör' } as const;
export type Supplier = keyof typeof SUPPLIERS;
export const COVER_DAYS = 14;

type L = { account: number; amount: number };
const nz = (l: L[]) => l.filter((x) => x.amount !== 0);

export function purchaseLines(kind: Supplier, net: number, bank: number) {
  const vat = Math.round(net * 12 / 100);
  if (kind === 'eu') return { vat, lines: nz([{ account: ACCOUNTS.euGoods, amount: net }, { account: ACCOUNTS.rcIn, amount: vat }, { account: ACCOUNTS.rcOut12, amount: -vat }, { account: bank, amount: -net }]) };
  return { vat, lines: nz([{ account: ACCOUNTS.seGoods, amount: net }, { account: ACCOUNTS.inVat, amount: vat }, { account: bank, amount: -(net + vat) }]) };
}
export function saleLines(net: number) {
  const vat = Math.round(net * 12 / 100);
  return { vat, gross: net + vat, lines: nz([{ account: ACCOUNTS.receivable, amount: net + vat }, { account: ACCOUNTS.sales, amount: -net }, { account: ACCOUNTS.vat12, amount: -vat }]) };
}
/** Rostsvinn i procent med en decimal */
export const lossPct = (green: number, roasted: number) => (green > 0 ? Math.round((green - roasted) * 1000 / green) / 10 : 0);
/** Kostnad per rostat kilo: snittpris för råkaffe delat med utbytet */
export const costPerRoasted = (greenCost: number, greenKg: number, roastedKg: number, roastedFromKg: number) =>
  greenKg > 0 && roastedKg > 0 && roastedFromKg > 0 ? Math.round((greenCost / greenKg) * roastedFromKg / roastedKg) : null;
/** Hur många dagar råkaffelagret räcker med de senaste 30 dagarnas rostning */
export const coverDays = (stock: number, usedLast30: number) => (usedLast30 > 0 ? Math.floor(stock / (usedLast30 / 30)) : null);
