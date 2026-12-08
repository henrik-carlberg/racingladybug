// Sågverk (ren logik). Belopp i öre, volym i kubikmeter med två decimaler.
// Timmer köps per m³fub efter inmätning: momsregistrerad skogsägare debiterar 25 % moms, en privat säljare som inte är
// momsregistrerad ingen moms. Sågade trävaror och biprodukter (flis, spån, bark) säljs med 25 % moms. Utbytet är sågad
// volym delat med timmervolym.
export const ACCOUNTS = { timber: 4026, sawn: 3194, byproducts: 3195, vat25: 2611, inVat: 2641, receivable: 1510 } as const;
export const PRODUCTS = { sawn: 'Sågade trävaror', chips: 'Flis', sawdust: 'Spån', bark: 'Bark' } as const;
export type Product = keyof typeof PRODUCTS;
export const MEASURE_DAYS = 14;

type L = { account: number; amount: number };
const nz = (l: L[]) => l.filter((x) => x.amount !== 0);

export const amountOf = (m3: number, price: number) => Math.round(m3 * price);
export function timberLines(net: number, registered: boolean, bank: number) {
  const vat = registered ? Math.round(net * 25 / 100) : 0;
  return { vat, gross: net + vat, lines: nz([{ account: ACCOUNTS.timber, amount: net }, { account: ACCOUNTS.inVat, amount: vat }, { account: bank, amount: -(net + vat) }]) };
}
export function saleLines(product: Product, net: number) {
  const vat = Math.round(net * 25 / 100);
  return { vat, gross: net + vat, lines: nz([{ account: ACCOUNTS.receivable, amount: net + vat }, { account: product === 'sawn' ? ACCOUNTS.sawn : ACCOUNTS.byproducts, amount: -net }, { account: ACCOUNTS.vat25, amount: -vat }]) };
}
/** Utbyte i procent med en decimal */
export const yieldPct = (logs: number, sawn: number) => (logs > 0 ? Math.round(sawn * 1000 / logs) / 10 : 0);
/** "12,5" → 12.5 m³ */
export function parseM3(s: string) { const v = Number(String(s).replace(/\s/g, '').replace(',', '.')); return Number.isFinite(v) && v > 0 && v <= 100000 ? Math.round(v * 100) / 100 : null; }
