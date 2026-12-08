// Bilskrot (ren logik). Belopp i öre, vikt i kilo.
// Fordon köps in från privatpersoner utan moms och från företag med moms. Metallskrot säljs till företag med omvänd
// skattskyldighet (ruta 41, ingen utgående moms). Begagnade delar säljs med 25 % moms. Mottagningsavgiften per fordon
// faktureras med 25 % moms på eget konto.
export const ACCOUNTS = { purchase: 4031, rcPurchase: 4415, rcIn: 2647, rcOut: 2614, scrap: 3233, parts: 3217, fee: 3218, vat25: 2611, inVat: 2641, receivable: 1510 } as const;
export const REPORT_DAYS = 30;

type L = { account: number; amount: number };
const nz = (l: L[]) => l.filter((x) => x.amount !== 0);

export const SELLERS = { private: 'Privatperson (ingen moms)', company: 'Företag – moms enligt faktura', company_rc: 'Företag – omvänd skattskyldighet (skrot)' } as const;
export type Seller = keyof typeof SELLERS;
/** Inköp: privatperson utan moms; företag med den moms som står på fakturan (0 tillåten); skrotfordon från företag med omvänd
 *  skattskyldighet – köparen redovisar 25 % utgående moms (ruta 23/30) och drar av samma belopp (ruta 48) */
export function purchaseLines(kind: Seller, price: number, invoiceVat: number, bank: number) {
  if (kind === 'company_rc') { const vat = Math.round(price * 25 / 100);
    return { vat, lines: nz([{ account: ACCOUNTS.rcPurchase, amount: price }, { account: ACCOUNTS.rcIn, amount: vat }, { account: ACCOUNTS.rcOut, amount: -vat }, { account: bank, amount: -price }]) }; }
  const vat = kind === 'company' ? invoiceVat : 0;
  return { vat, lines: nz([{ account: ACCOUNTS.purchase, amount: price - vat }, { account: ACCOUNTS.inVat, amount: vat }, { account: bank, amount: -price }]) };
}
export function feeLines(gross: number) {
  const vat = Math.round(gross * 20 / 100);
  return { vat, lines: nz([{ account: ACCOUNTS.receivable, amount: gross }, { account: ACCOUNTS.fee, amount: -(gross - vat) }, { account: ACCOUNTS.vat25, amount: -vat }]) };
}
export const scrapLines = (net: number): L[] => nz([{ account: ACCOUNTS.receivable, amount: net }, { account: ACCOUNTS.scrap, amount: -net }]);
export function partLines(gross: number) {
  const vat = Math.round(gross * 20 / 100);
  return { vat, lines: nz([{ account: ACCOUNTS.receivable, amount: gross }, { account: ACCOUNTS.parts, amount: -(gross - vat) }, { account: ACCOUNTS.vat25, amount: -vat }]) };
}
/** Momsregistreringsnummer för omvänd skattskyldighet: SE + 12 siffror */
export const validVatNo = (s: string) => /^SE\d{10}01$/.test(s.replace(/[\s-]/g, '').toUpperCase());
export const normVatNo = (s: string) => s.replace(/[\s-]/g, '').toUpperCase();
export function normReg(s: string) { return s.toUpperCase().replace(/[\s-]/g, ''); }
