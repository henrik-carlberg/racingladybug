// Bryggeri (ren logik). Belopp i öre, volymer i liter.
// Bryggkostnader samlas på pågående tillverkning per batch och flyttas till färdiga varor vid tappning.
// Försäljning till krogar och butiker faktureras med 25 % moms; pant tas ut per förpackning och redovisas som skuld till Returpack (moms även på panten).
// Alkoholskatt på öl över 2,8 volymprocent: liter × volymprocent × skattesats (kr per volymprocent och liter), avrundat till hela kronor.
export const ACCOUNTS = { sales: 3129, wip: 1473, finished: 1474, cogs: 4014, tax: 4015, pant: 2474, taxLiability: 2660, vat25: 2611, inVat: 2641, receivable: 1510 } as const;
export const TAX_FREE_ABV_TENTHS = 28; // 2,8 %
export const YIELD_WARN_PCT = 15;

type L = { account: number; amount: number };
const nz = (l: L[]) => l.filter((x) => x.amount !== 0);

/** "5,2" → 52 (tiondels procent) */
export function parseAbv(s: string): number | null {
  const v = Number(String(s).replace(/\s|%/g, '').replace(',', '.'));
  return Number.isFinite(v) && v >= 0 && v <= 70 ? Math.round(v * 10) : null;
}
/** "1 250,5" → 1250.5 liter (en decimal) */
export function parseLiters(s: string): number | null {
  const v = Number(String(s).replace(/\s/g, '').replace(',', '.'));
  return Number.isFinite(v) && v > 0 && v < 1e7 ? Math.round(v * 10) / 10 : null;
}
export const vatIn = (gross: number, rate: number) => Math.round(gross * rate / (100 + rate));

export function costLines(gross: number, rate: number, bank: number) {
  const vat = vatIn(gross, rate);
  return { net: gross - vat, vat, lines: nz([{ account: ACCOUNTS.wip, amount: gross - vat }, { account: ACCOUNTS.inVat, amount: vat }, { account: bank, amount: -gross }]) };
}
export const packageLines = (cost: number): L[] => [{ account: ACCOUNTS.finished, amount: cost }, { account: ACCOUNTS.wip, amount: -cost }];
/** Svinn i procent av planerad volym (0 om mer än planerat tappades) */
export const yieldLossPct = (planned: number, produced: number) => (planned <= 0 ? 0 : Math.max(0, Math.round((planned - produced) / planned * 1000) / 10));

/** Kostnad för sålda liter: andelen av batchens kostnad; sista försäljningen tar det som är kvar så att lagret går jämnt ut */
export function cogsOf({ cost, produced, sold, cogsSoFar, liters }: { cost: number; produced: number; sold: number; cogsSoFar: number; liters: number }) {
  if (Math.round((sold + liters) * 10) >= Math.round(produced * 10)) return cost - cogsSoFar;
  return Math.round(cost * liters / produced);
}
export function saleLines({ beerNet, pantNet, cogs }: { beerNet: number; pantNet: number; cogs: number }) {
  const vat = Math.round((beerNet + pantNet) * 25 / 100);
  return { gross: beerNet + pantNet + vat, vat, lines: nz([{ account: ACCOUNTS.receivable, amount: beerNet + pantNet + vat }, { account: ACCOUNTS.sales, amount: -beerNet }, { account: ACCOUNTS.pant, amount: -pantNet },
    { account: ACCOUNTS.vat25, amount: -vat }, { account: ACCOUNTS.cogs, amount: cogs }, { account: ACCOUNTS.finished, amount: -cogs }]) };
}
/** Alkoholskatt: rate i öre per volymprocent och liter, abv i tiondels procent */
export function alcoholTax(rows: { liters: number; abv: number }[], rate: number) {
  const basis = rows.filter((r) => r.abv > TAX_FREE_ABV_TENTHS).reduce((s, r) => s + r.liters * r.abv / 10, 0);
  return { basis: Math.round(basis * 10) / 10, tax: Math.round(basis * rate / 100) * 100 };
}
export const taxLines = (tax: number): L[] => [{ account: ACCOUNTS.tax, amount: tax }, { account: ACCOUNTS.taxLiability, amount: -tax }];
/** Returpacks faktura för pant: skulden minskar, ingående moms dras */
export function pantSettleLines(net: number, bank: number) {
  const vat = Math.round(net * 25 / 100);
  return { vat, lines: [{ account: ACCOUNTS.pant, amount: net }, { account: ACCOUNTS.inVat, amount: vat }, { account: bank, amount: -(net + vat) }] };
}
