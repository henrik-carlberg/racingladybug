// Destilleri (ren logik). Belopp i öre, volymer i liter, alkoholhalt i tiondels volymprocent.
// Kostnader samlas per tillverkning på pågående arbete (1456) och flyttas till färdiga varor (1457) vid buteljering. Under fatlagring
// mäts volym och styrka; avdunstningen (änglarnas andel) minskar mängden ren alkohol men inte kostnaden. Försäljning i Sverige har
// 25 % moms och alkoholskatt per liter ren alkohol när varan lämnar skatteupplaget; export utanför EU är momsfri (ruta 36) och skattefri.
export const ACCOUNTS = { sales: 3240, export: 3241, wip: 1456, finished: 1457, cogs: 4040, tax: 4041, taxLiability: 2660, vat25: 2611, inVat: 2641, receivable: 1510 } as const;
/** Skattesats för spritdrycker i kronor per liter ren alkohol – förifylld, stäm av mot Skatteverkets aktuella sats */
export const SPIRIT_RATE = 516.10;
export const CHANNELS = { systembolaget: 'Systembolaget', trade: 'Krog eller butik', export: 'Export utanför EU' } as const;
export type Channel = keyof typeof CHANNELS;

type L = { account: number; amount: number };
const nz = (l: L[]) => l.filter((x) => x.amount !== 0);

export function parseAbv(s: string): number | null {
  const v = Number(String(s).replace(/\s|%/g, '').replace(',', '.'));
  return Number.isFinite(v) && v > 0 && v <= 96 ? Math.round(v * 10) : null;
}
export function parseLiters(s: string): number | null {
  const v = Number(String(s).replace(/\s/g, '').replace(',', '.'));
  return Number.isFinite(v) && v > 0 && v < 1e7 ? Math.round(v * 10) / 10 : null;
}
/** Liter ren alkohol (två decimaler) */
export const lpa = (liters: number, abv: number) => Math.round(liters * abv / 10) / 100;
/** Avdunstning i procent av ren alkohol mellan två mätningar */
export const lossPct = (before: number, after: number) => (before > 0 ? Math.max(0, Math.round((before - after) / before * 1000) / 10) : 0);
export function costLines(gross: number, rate: number, bank: number) {
  const vat = Math.round(gross * rate / (100 + rate));
  return { vat, lines: nz([{ account: ACCOUNTS.wip, amount: gross - vat }, { account: ACCOUNTS.inVat, amount: vat }, { account: bank, amount: -gross }]) };
}
export const bottleLines = (cost: number): L[] => nz([{ account: ACCOUNTS.finished, amount: cost }, { account: ACCOUNTS.wip, amount: -cost }]);
export function cogsOf({ cost, produced, sold, cogsSoFar, liters }: { cost: number; produced: number; sold: number; cogsSoFar: number; liters: number }) {
  if (Math.round((sold + liters) * 10) >= Math.round(produced * 10)) return cost - cogsSoFar;
  return Math.round(cost * liters / produced);
}
/** Försäljning exklusive moms; export utan moms */
export function saleLines(channel: Channel, net: number, cogs: number) {
  const vat = channel === 'export' ? 0 : Math.round(net * 25 / 100);
  return { vat, lines: nz([{ account: ACCOUNTS.receivable, amount: net + vat }, { account: channel === 'export' ? ACCOUNTS.export : ACCOUNTS.sales, amount: -net }, { account: ACCOUNTS.vat25, amount: -vat },
    { account: ACCOUNTS.cogs, amount: cogs }, { account: ACCOUNTS.finished, amount: -cogs }]) };
}
/** Alkoholskatt: liter ren alkohol × sats (öre per liter), avrundat nedåt till hela kronor */
export const spiritTax = (pure: number, rate: number) => Math.floor(Math.round(pure * 100) * rate / 10000) * 100;
export const taxLines = (tax: number): L[] => nz([{ account: ACCOUNTS.tax, amount: tax }, { account: ACCOUNTS.taxLiability, amount: -tax }]);
export const prevMonth = (iso: string) => { const [y, m] = iso.split('-').map(Number); return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`; };
