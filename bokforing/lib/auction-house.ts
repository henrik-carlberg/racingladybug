// Auktionsfirma (ren logik). Belopp i öre.
// Förmedling i inlämnarens namn: köparen betalar klubbat pris plus köparprovision; inlämnaren får klubbat pris minus
// säljarprovision (och följerätt för konst). Båda provisionerna är galleriets tjänster med 25 % moms (inkl. moms i procentsatsen).
// Inlämnarens del är en skuld tills avräkningsnotan betalas ut.
import { resaleRight } from './art-dealer';
export const ACCOUNTS = { premium: 3054, commission: 3055, outVat: 2611, consignorDebt: 2882, resaleDebt: 2896 } as const;
export const UNSETTLED_DAYS = 30;

export function saleLines(o: { hammer: number; buyerPct: number; sellerPct: number; art: boolean; protected: boolean; year: number; eurRate: number; bank: number }) {
  const premium = Math.round(o.hammer * o.buyerPct / 100), premiumVat = Math.round(premium * 20 / 100);
  const commission = Math.round(o.hammer * o.sellerPct / 100), commissionVat = Math.round(commission * 20 / 100);
  const rr = o.art ? resaleRight({ priceExVat: o.hammer, eurRate: o.eurRate, year: o.year, resale: true, protected: o.protected }) : 0;
  const share = o.hammer - commission - rr;
  if (share < 0) throw new Error('Provision och följerätt överstiger klubbat pris');
  const vat = premiumVat + commissionVat;
  const lines: { account: number; amount: number }[] = [{ account: o.bank, amount: o.hammer + premium }];
  if (premium) lines.push({ account: ACCOUNTS.premium, amount: -(premium - premiumVat) });
  if (commission) lines.push({ account: ACCOUNTS.commission, amount: -(commission - commissionVat) });
  if (vat) lines.push({ account: ACCOUNTS.outVat, amount: -vat });
  if (share) lines.push({ account: ACCOUNTS.consignorDebt, amount: -share });
  if (rr) lines.push({ account: ACCOUNTS.resaleDebt, amount: -rr });
  return { premium, commission, vat, resaleRight: rr, share, buyerPays: o.hammer + premium, lines };
}
export const settleLines = (share: number, bank: number) => [{ account: ACCOUNTS.consignorDebt, amount: share }, { account: bank, amount: -share }];
