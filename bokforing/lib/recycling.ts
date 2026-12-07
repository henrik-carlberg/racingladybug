// Återvinning och skrot (ren logik). Belopp i öre, vikt i kilo med två decimaler.
// Köp av skrot från företag: omvänd skattskyldighet – köparen redovisar momsen (ruta 23/30/48). Köp från privatpersoner: ingen moms.
// Försäljning till återvinnare i Sverige: omvänd skattskyldighet, säljaren tar inte ut moms. Skrot får inte betalas kontant.
import { rcCostLines } from './purchase-rc';
import { GOODS_RC_ACCOUNT } from './goods-rc';
export const ACCOUNTS = { companyPurchase: 4415, privatePurchase: 4020, sales: GOODS_RC_ACCOUNT, receivable: 1510 } as const;
export const PAYMENTS = { bank: 'Bankgiro/konto', swish: 'Swish', cash: 'Kontant' } as const;
export type Payment = keyof typeof PAYMENTS;

type L = { account: number; amount: number };

/** "1 234,5" → 1234.5 kg */
export function parseKg(s: string): number | null {
  const v = Number(String(s).replace(/\s/g, '').replace(',', '.'));
  return Number.isFinite(v) && v > 0 && v <= 1_000_000 ? Math.round(v * 100) / 100 : null;
}
export const amountOf = (kg: number, pricePerKg: number) => Math.round(kg * pricePerKg);
export function purchaseLines(kind: 'company' | 'private', net: number, bank: number) {
  if (kind === 'private') return { vat: 0, lines: [{ account: ACCOUNTS.privatePurchase, amount: net }, { account: bank, amount: -net }] as L[] };
  const r = rcCostLines([{ account: ACCOUNTS.companyPurchase, amount: net }], 'goods');
  return { vat: r.vat, lines: [...r.lines, { account: bank, amount: -net }] as L[] };
}
export const saleLines = (net: number): L[] => [{ account: ACCOUNTS.receivable, amount: net }, { account: ACCOUNTS.sales, amount: -net }];
/** Marginal per sort: försäljning minus genomsnittligt inköpspris för sålda kilo */
export function margin(o: { boughtKg: number; boughtNet: number; soldKg: number; soldNet: number }) {
  const avg = o.boughtKg > 0 ? o.boughtNet / o.boughtKg : 0;
  const cost = Math.round(o.soldKg * avg);
  return { avgCost: Math.round(avg), cost, margin: o.soldNet - cost, stockKg: Math.round((o.boughtKg - o.soldKg) * 100) / 100 };
}
