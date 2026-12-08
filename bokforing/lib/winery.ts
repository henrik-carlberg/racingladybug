// Vingård och cider (ren logik). Belopp i öre, volymer i liter, alkoholhalt i tiondels volymprocent.
// Skörden registreras per druvsort i kilo. Kostnader för en tillverkning samlas på pågående arbete (1452) och flyttas till
// färdiga varor (1453) vid buteljering. Försäljning på gården och till krogar och Systembolaget faktureras med 25 % moms; kostnaden
// för sålda liter tas från lagret. Alkoholskatt på vin och andra jästa drycker tas ut per liter i skatteklasser efter alkoholhalt
// och redovisas per månad för det som lämnat skatteupplaget.
export const ACCOUNTS = { sales: 3222, wip: 1452, finished: 1453, cogs: 4032, tax: 4033, taxLiability: 2660, vat25: 2611, inVat: 2641, receivable: 1510 } as const;
export const CHANNELS = { farm: 'Gårdsförsäljning', trade: 'Krog eller butik', systembolaget: 'Systembolaget' } as const;
export type Channel = keyof typeof CHANNELS;

type L = { account: number; amount: number };
const nz = (l: L[]) => l.filter((x) => x.amount !== 0);

/** Skatteklasser för vin och andra jästa drycker: över `from` till och med `to` (tiondels procent). Satserna i kronor per liter är förifyllda
 *  i deklarationen och ska kontrolleras mot Skatteverkets aktuella satser. */
export const BANDS = [
  { key: 'b1', from: 22, to: 45, label: 'över 2,25 – 4,5 %', rate: 9.19 },
  { key: 'b2', from: 45, to: 70, label: 'över 4,5 – 7 %', rate: 13.59 },
  { key: 'b3', from: 70, to: 85, label: 'över 7 – 8,5 %', rate: 20.09 },
  { key: 'b4', from: 85, to: 150, label: 'över 8,5 – 15 %', rate: 28.30 },
  { key: 'b5', from: 150, to: 180, label: 'över 15 – 18 %', rate: 59.69 },
] as const;
/** Skatteklass för en alkoholhalt; null = skattefri (högst 2,25 %) eller utanför vin (över 18 %) */
export const bandOf = (abv: number) => BANDS.find((b) => abv > b.from && abv <= b.to)?.key ?? null;
export function parseAbv(s: string): number | null {
  const v = Number(String(s).replace(/\s|%/g, '').replace(',', '.'));
  return Number.isFinite(v) && v >= 0 && v <= 22 ? Math.round(v * 10) : null;
}
export function parseLiters(s: string): number | null {
  const v = Number(String(s).replace(/\s/g, '').replace(',', '.'));
  return Number.isFinite(v) && v > 0 && v < 1e7 ? Math.round(v * 10) / 10 : null;
}
/** Skatt per klass: liter × sats (öre per liter), avrundat nedåt till hela kronor per klass */
export function wineTax(rows: { liters: number; abv: number }[], rates: Record<string, number>) {
  const by = new Map<string, number>();
  for (const r of rows) { const b = bandOf(r.abv); if (b) by.set(b, (by.get(b) ?? 0) + r.liters); }
  const lines = BANDS.filter((b) => by.has(b.key)).map((b) => { const liters = Math.round(by.get(b.key)! * 10) / 10; return { band: b.key, label: b.label, liters, tax: Math.floor(liters * (rates[b.key] ?? 0) / 100) * 100 }; });
  return { lines, total: lines.reduce((s, l) => s + l.tax, 0) };
}
export const taxLines = (tax: number): L[] => nz([{ account: ACCOUNTS.tax, amount: tax }, { account: ACCOUNTS.taxLiability, amount: -tax }]);
export function costLines(gross: number, rate: number, bank: number) {
  const vat = Math.round(gross * rate / (100 + rate));
  return { vat, lines: nz([{ account: ACCOUNTS.wip, amount: gross - vat }, { account: ACCOUNTS.inVat, amount: vat }, { account: bank, amount: -gross }]) };
}
export const bottleLines = (cost: number): L[] => nz([{ account: ACCOUNTS.finished, amount: cost }, { account: ACCOUNTS.wip, amount: -cost }]);
/** Kostnad för sålda liter; sista försäljningen tar resten så att lagret går jämnt ut */
export function cogsOf({ cost, produced, sold, cogsSoFar, liters }: { cost: number; produced: number; sold: number; cogsSoFar: number; liters: number }) {
  if (Math.round((sold + liters) * 10) >= Math.round(produced * 10)) return cost - cogsSoFar;
  return Math.round(cost * liters / produced);
}
/** Gårdsförsäljning betalas direkt (bank), övriga faktureras (kundfordran); belopp exklusive moms */
export function saleLines(channel: Channel, net: number, cogs: number, bank: number) {
  const vat = Math.round(net * 25 / 100);
  return { vat, gross: net + vat, lines: nz([{ account: channel === 'farm' ? bank : ACCOUNTS.receivable, amount: net + vat }, { account: ACCOUNTS.sales, amount: -net }, { account: ACCOUNTS.vat25, amount: -vat },
    { account: ACCOUNTS.cogs, amount: cogs }, { account: ACCOUNTS.finished, amount: -cogs }]) };
}
/** Liter per kilo druvor (utbyte) */
export const yieldPerKg = (liters: number, kg: number) => (kg > 0 ? Math.round(liters / kg * 100) / 100 : 0);
/** Föregående månad (YYYY-MM) */
export const prevMonthOf = (iso: string) => { const [y, m] = iso.split('-').map(Number); return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`; };
