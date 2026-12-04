// Konsthandel och följerätt (ren logik). Belopp i öre.
// - Upphovsmannens egen försäljning av konstverk: 12 % moms (gäller konstnären själv eller dödsboet, inte ett aktiebolag).
// - Förmedling i konstnärens namn: galleriets provision är en tjänst med 25 % moms; konstnärens del är en skuld, inte galleriets intäkt.
// - Inköpta verk: vinstmarginalbeskattning (VMB) – 20 % av positiv marginal (moms 25 % räknat inifrån).
// - Följerätt (URL 26 j §): vid vidareförsäljning genom yrkesverksam handlare när priset exkl. moms är minst 1/20 prisbasbelopp
//   och upphovsmannen lever eller har varit död i mindre än 70 år. Trappa i euro: 5 % upp till 50 000, 3 % till 200 000, 1 % till 350 000,
//   0,5 % till 500 000 och 0,25 % därutöver – högst 12 500 euro. Redovisas och betalas via upphovsrättsorganisationen.
import { pbb } from './brf';
export type Mode = 'artist' | 'commission' | 'own';
export const MODE_LABELS: Record<Mode, string> = { artist: 'Eget verk (12 % moms)', commission: 'Förmedling i konstnärens namn', own: 'Inköpt verk (VMB)' };
export const ACCOUNTS = { stock: 1463, cogs: 4010, vmbBase: 3213, vmbOther: 3214, artistSales: 3002, vat12: 2621, commission: 3044, outVat: 2611, artistDebt: 2892, resaleCost: 4091, resaleDebt: 2896 } as const;
export const RESALE_CAP_EUR = 12500;
const TIERS: [number, number][] = [[50000, 5], [200000, 3], [350000, 1], [500000, 0.5], [Infinity, 0.25]];

type L = { account: number; amount: number }[];

/** Lägsta pris (exkl. moms) för följerätt: 1/20 prisbasbelopp */
export const resaleThreshold = (year: number) => Math.round(pbb(year) / 20);

/** Följerätt i öre. eurRate = kronor per euro. */
export function resaleRight(o: { priceExVat: number; eurRate: number; year: number; resale: boolean; protected: boolean }) {
  if (!o.resale || !o.protected || o.priceExVat < resaleThreshold(o.year)) return 0;
  const eur = (n: number) => Math.round(n * o.eurRate * 100);
  let rest = o.priceExVat, prev = 0, sum = 0;
  for (const [limit, pct] of TIERS) {
    const width = limit === Infinity ? rest : Math.min(rest, eur(limit) - eur(prev));
    sum += width * pct / 100; rest -= width; prev = limit;
    if (rest <= 0) break;
  }
  return Math.min(Math.round(sum), eur(RESALE_CAP_EUR));
}

export const purchaseLines = (purchase: number, bank: number): L => [{ account: ACCOUNTS.stock, amount: purchase }, { account: bank, amount: -purchase }];

/** VMB på konst: 20 % av positiv marginal */
export function vmbVat(price: number, purchase: number) {
  const margin = price - purchase;
  if (margin <= 0) return { vat: 0, margin, base: 0 };
  const vat = Math.round(margin * 20 / 100);
  return { vat, margin, base: margin - vat };
}

/** Försäljning. price = vad köparen betalar (inkl. moms). */
export function saleLines(o: { mode: Mode; price: number; purchase: number; commissionPct: number; resale: boolean; protected: boolean; eurRate: number; year: number; bank: number }) {
  const lines: L = [{ account: o.bank, amount: o.price }];
  if (o.mode === 'artist') {
    const vat = Math.round(o.price * 12 / 112);
    lines.push({ account: ACCOUNTS.artistSales, amount: -(o.price - vat) }, { account: ACCOUNTS.vat12, amount: -vat });
    return { lines, vat, resaleRight: 0, artistShare: null as number | null, income: o.price - vat };
  }
  if (o.mode === 'commission') {
    const commission = Math.round(o.price * o.commissionPct / 100);
    const vat = Math.round(commission * 20 / 100);
    const rr = resaleRight({ priceExVat: o.price, eurRate: o.eurRate, year: o.year, resale: o.resale, protected: o.protected });
    const artistShare = o.price - commission - rr;
    if (artistShare < 0) throw new Error('Provision och följerätt överstiger priset');
    lines.push({ account: ACCOUNTS.commission, amount: -(commission - vat) });
    if (vat) lines.push({ account: ACCOUNTS.outVat, amount: -vat });
    lines.push({ account: ACCOUNTS.artistDebt, amount: -artistShare });
    if (rr) lines.push({ account: ACCOUNTS.resaleDebt, amount: -rr });
    return { lines, vat, resaleRight: rr, artistShare, income: commission - vat };
  }
  const v = vmbVat(o.price, o.purchase);
  if (v.base) lines.push({ account: ACCOUNTS.vmbBase, amount: -v.base });
  lines.push({ account: ACCOUNTS.vmbOther, amount: -(o.price - v.vat - v.base) });
  if (v.vat) lines.push({ account: ACCOUNTS.outVat, amount: -v.vat });
  lines.push({ account: ACCOUNTS.cogs, amount: o.purchase }, { account: ACCOUNTS.stock, amount: -o.purchase });
  const rr = resaleRight({ priceExVat: o.price - v.vat, eurRate: o.eurRate, year: o.year, resale: o.resale, protected: o.protected });
  if (rr) lines.push({ account: ACCOUNTS.resaleCost, amount: rr }, { account: ACCOUNTS.resaleDebt, amount: -rr });
  return { lines, vat: v.vat, resaleRight: rr, artistShare: null as number | null, income: o.price - v.vat - o.purchase - rr };
}
