// Bilskrot (ren logik). Belopp i öre, vikt i kilo.
// Fordon köps in från privatpersoner utan moms och från företag med moms. Metallskrot säljs till företag med omvänd
// skattskyldighet (ruta 41, ingen utgående moms). Begagnade delar säljs med 25 % moms. Mottagningsavgiften per fordon
// faktureras med 25 % moms på eget konto.
export const ACCOUNTS = { purchase: 4031, scrap: 3233, parts: 3217, fee: 3218, vat25: 2611, inVat: 2641, receivable: 1510 } as const;
export const REPORT_DAYS = 30;

type L = { account: number; amount: number };
const nz = (l: L[]) => l.filter((x) => x.amount !== 0);

/** Inköp: privatperson utan moms, företag med 25 % moms (priset anges inklusive moms) */
export function purchaseLines(company: boolean, price: number, bank: number) {
  const vat = company ? Math.round(price * 20 / 100) : 0;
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
