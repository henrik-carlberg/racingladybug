// Guldsmed och urmakare (ren logik). Belopp i öre, vikt i gram.
// Reparationer tas emot med förskott (moms när förskottet betalas, nettot som skuld 2495) och intäktsförs med 25 % moms när kunden hämtar. Guld och smycken köps in
// från privatpersoner utan moms mot legitimation: begagnade smycken för återförsäljning går till vinstmarginalbeskattningen
// (inköp 4012, försäljning 3211 – momsen räknas på periodens marginal på sidan Vinstmarginalbeskattning), smältguld kostnadsförs
// och säljs till affinör med omvänd skattskyldighet (ruta 41) och investeringsguld säljs momsfritt (ruta 42). Nya smycken 25 %.
export const ACCOUNTS = { repair: 3219, jewellery: 3220, investment: 3221, refinery: 3234, vmbSales: 3211, vmbPurchases: 4012, melt: 4029, investPurchase: 4030,
  deposit: 2495, vat25: 2611, receivable: 1510 } as const;
export const UNCOLLECTED_DAYS = 60;

type L = { account: number; amount: number };
const nz = (l: L[]) => l.filter((x) => x.amount !== 0);
export const vat25In = (g: number) => Math.round(g * 20 / 100);

export const PURCHASES = { resale: 'Begagnat smycke för återförsäljning (VMB)', melt: 'Smältguld till affinör', investment: 'Investeringsguld (tackor, mynt)' } as const;
export type Purchase = keyof typeof PURCHASES;
export const purchaseAccount = (k: Purchase) => (k === 'resale' ? ACCOUNTS.vmbPurchases : k === 'melt' ? ACCOUNTS.melt : ACCOUNTS.investPurchase);
export const purchaseLines = (k: Purchase, price: number, bank: number): L[] => nz([{ account: purchaseAccount(k), amount: price }, { account: bank, amount: -price }]);

export const SALES = { new: 'Nytt smycke eller ur (25 % moms)', used: 'Begagnat smycke (vinstmarginalbeskattning)', investment: 'Investeringsguld (momsfritt)', refinery: 'Guld till affinör (omvänd skattskyldighet)' } as const;
export type Sale = keyof typeof SALES;
/** Försäljning: nytt 25 %, begagnat hela priset på VMB-kontot (momsen räknas på marginalen per period), investeringsguld och guld till affinör utan moms */
export function saleLines(k: Sale, amount: number, bank: number) {
  if (k === 'new') { const vat = vat25In(amount); return { vat, lines: nz([{ account: bank, amount }, { account: ACCOUNTS.jewellery, amount: -(amount - vat) }, { account: ACCOUNTS.vat25, amount: -vat }]) }; }
  const acc = k === 'used' ? ACCOUNTS.vmbSales : k === 'investment' ? ACCOUNTS.investment : ACCOUNTS.refinery;
  return { vat: 0, lines: nz([{ account: k === 'refinery' ? ACCOUNTS.receivable : bank, amount }, { account: acc, amount: -amount }]) };
}
/** Förskott: momsen redovisas när betalningen tas emot, nettot är en skuld till kunden */
export const depositLines = (amount: number, bank: number): L[] => { const v = vat25In(amount); return nz([{ account: bank, amount }, { account: ACCOUNTS.deposit, amount: -(amount - v) }, { account: ACCOUNTS.vat25, amount: -v }]); };
/** Uthämtning av reparation: förskottet avräknas, resten betalas; 25 % moms på hela priset minus momsen som redan redovisats på förskottet */
export function collectLines(price: number, deposit: number, bank: number) {
  if (deposit > price) throw new Error('Förskottet är större än priset');
  const vat = vat25In(price), dv = vat25In(deposit);
  return { vat, due: price - deposit, lines: nz([{ account: bank, amount: price - deposit }, { account: ACCOUNTS.deposit, amount: deposit - dv }, { account: ACCOUNTS.repair, amount: -(price - vat) }, { account: ACCOUNTS.vat25, amount: -(vat - dv) }]) };
}
/** Halt i karat → tusendelar ("18" → 750, "14" → 585, "750" → 750) */
export function fineness(s: string): number | null {
  const v = Number(String(s).replace(/\s|k|K|ct/g, '').replace(',', '.'));
  if (!Number.isFinite(v) || v <= 0) return null;
  if (v <= 24) return Math.round(v / 24 * 1000);
  return v <= 1000 ? Math.round(v) : null;
}
/** Rent guld i gram */
export const fineGrams = (grams: number, fine: number) => Math.round(grams * fine) / 1000;
