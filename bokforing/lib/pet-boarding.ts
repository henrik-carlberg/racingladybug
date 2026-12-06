// Hundpensionat och djurdagis (ren logik). Belopp i öre.
// Djurpensionat och hunddagis har 25 % moms. Pension betalas vid hämtning (nätter × pris). Klippkort för dagis är förskott:
// momsen redovisas vid köpet och nettot intäktsförs per dag. Månadsabonnemang faktureras i efterskott per månad.
// Djuret måste ha giltigt vaccinationsintyg för hela vistelsen för att få checka in.
export const ACCOUNTS = { boarding: 3080, daycare: 3081, cardAdvance: 2885, vat: 2611, receivable: 1510 } as const;
export const VACC_WARN_DAYS = 14;

const DAY = 86400000;
export const nights = (a: string, d: string) => Math.round((Date.parse(d) - Date.parse(a)) / DAY);
export const vatIn = (gross: number) => Math.round(gross * 20 / 100);
export const slice = (total: number, parts: number, done: number, count: number) => Math.round(total * (done + count) / parts) - Math.round(total * done / parts);
export const vaccinatedFor = (until: string | null, depart: string) => !!until && until >= depart;

export function stayLines(gross: number, bank: number) {
  const vat = vatIn(gross), net = gross - vat;
  return { vat, net, lines: [{ account: bank, amount: gross }, { account: ACCOUNTS.boarding, amount: -net }, { account: ACCOUNTS.vat, amount: -vat }] };
}
export function cardLines(gross: number, bank: number) {
  const vat = vatIn(gross), net = gross - vat;
  return { vat, net, lines: [{ account: bank, amount: gross }, { account: ACCOUNTS.cardAdvance, amount: -net }, { account: ACCOUNTS.vat, amount: -vat }] };
}
export const useLines = (amount: number) => [{ account: ACCOUNTS.cardAdvance, amount }, { account: ACCOUNTS.daycare, amount: -amount }];
export function monthlyLines(net: number) {
  const vat = Math.round(net * 25 / 100);
  return { vat, lines: [{ account: ACCOUNTS.receivable, amount: net + vat }, { account: ACCOUNTS.daycare, amount: -net }, { account: ACCOUNTS.vat, amount: -vat }] };
}
