// Städföretag (ren logik). Belopp i öre.
// Städning har 25 % moms. Privatkunder får RUT-avdrag med 50 % av arbetskostnaden inklusive moms, högst 75 000 kr per person och år;
// kunden betalar resten och avdraget begärs från Skatteverket (fordran 1513 tills det betalas ut).
// Företagskunder faktureras hela beloppet med moms. Utförda besök faktureras samlat per månad.
export const ACCOUNTS = { cleaning: 3095, vat: 2611, receivable: 1510, rut: 1513, materials: 5460, inVat: 2641 } as const;
export const RUT_PCT = 50;
export const RUT_CAP = 7500000;

type L = { account: number; amount: number };
const nz = (l: L[]) => l.filter((x) => x.amount !== 0);

/** RUT för en faktura: 50 % av bruttot, begränsat av vad som återstår av årets tak */
export const rutFor = (gross: number, usedThisYear: number) => Math.max(0, Math.min(Math.round(gross * RUT_PCT / 100), RUT_CAP - usedThisYear));
export function invoiceLines({ net, rut }: { net: number; rut: number }) {
  const vat = Math.round(net * 25 / 100), gross = net + vat;
  return { vat, gross, customer: gross - rut, lines: nz([{ account: ACCOUNTS.receivable, amount: gross - rut }, { account: ACCOUNTS.rut, amount: rut }, { account: ACCOUNTS.cleaning, amount: -net }, { account: ACCOUNTS.vat, amount: -vat }]) };
}
export const rutPaidLines = (amount: number, bank: number): L[] => [{ account: bank, amount }, { account: ACCOUNTS.rut, amount: -amount }];
export function materialLines(gross: number, bank: number) {
  const vat = Math.round(gross * 20 / 100);
  return { vat, lines: [{ account: ACCOUNTS.materials, amount: gross - vat }, { account: ACCOUNTS.inVat, amount: vat }, { account: bank, amount: -gross }] };
}
export const normPnr = (s: string) => s.replace(/[\s-]/g, '');
export const validPnr = (s: string) => /^(19|20)\d{2}(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])\d{4}$/.test(s);
export const maskPnr = (s: string) => `${s.slice(0, 8)}-XXXX`;
