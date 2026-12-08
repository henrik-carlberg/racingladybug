// Bilbärgning (ren logik). Belopp i öre.
// Bärgning debiteras per kilometer och timme med 25 % moms. I assistansärenden betalar fordonsägaren självrisken och
// försäkrings- eller assistansbolaget resten (egen fordran). Fordon som står kvar på uppställningsplatsen debiteras per dygn.
export const ACCOUNTS = { towing: 3203, storage: 3204, insurer: 1516, vat25: 2611, receivable: 1510 } as const;
export const STORAGE_DAYS = 30;

type L = { account: number; amount: number };
const nz = (l: L[]) => l.filter((x) => x.amount !== 0);

export const towingNet = (km: number, kmRate: number, hours: number, hourRate: number) => Math.round(km * kmRate + hours * hourRate);
export function jobLines(net: number, insured: boolean, excess: number) {
  const vat = Math.round(net * 25 / 100), gross = net + vat;
  const customer = insured ? Math.min(excess, gross) : gross, insurer = gross - customer;
  return { vat, gross, customer, insurer, lines: nz([{ account: ACCOUNTS.receivable, amount: customer }, { account: ACCOUNTS.insurer, amount: insurer }, { account: ACCOUNTS.towing, amount: -net }, { account: ACCOUNTS.vat25, amount: -vat }]) };
}
export const storageDays = (from: string, to: string) => Math.max(0, Math.round((Date.parse(to + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z')) / 86400000));
export function storageLines(days: number, rateGross: number, bank: number) {
  const gross = days * rateGross, vat = Math.round(gross * 20 / 100);
  return { gross, vat, lines: nz([{ account: bank, amount: gross }, { account: ACCOUNTS.storage, amount: -(gross - vat) }, { account: ACCOUNTS.vat25, amount: -vat }]) };
}
export const insurerPaidLines = (amount: number, bank: number): L[] => [{ account: bank, amount }, { account: ACCOUNTS.insurer, amount: -amount }];
