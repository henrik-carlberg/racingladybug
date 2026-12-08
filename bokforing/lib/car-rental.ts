// Biluthyrning (ren logik). Belopp i öre.
// Hyra per dygn och kilometer över det fria antalet med 25 % moms, tankning med 25 % moms. Depositionen är en skuld tills
// den avräknas mot hyran eller betalas tillbaka. Skada vid återlämning: kunden betalar upp till självrisken (skadestånd,
// utanför momsen) och resten är en fordran på försäkringsbolaget.
export const ACCOUNTS = { rental: 3208, fuel: 3209, damage: 3210, deposit: 2494, insurer: 1517, insurance: 3994, vat25: 2611, receivable: 1510 } as const;
export const OVERDUE_DAYS = 0;

type L = { account: number; amount: number };
const nz = (l: L[]) => l.filter((x) => x.amount !== 0);

export const rentalDays = (from: string, to: string) => Math.max(1, Math.round((Date.parse(to + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z')) / 86400000));
export const extraKm = (km: number, freePerDay: number, days: number) => Math.max(0, km - freePerDay * days);

export function settle(o: { days: number; dayRate: number; km: number; freePerDay: number; kmRate: number; fuel: number; damage: number; excess: number; deposit: number; bank: number }) {
  const extra = extraKm(o.km, o.freePerDay, o.days);
  const rental = o.days * o.dayRate + Math.round(extra * o.kmRate);
  const vat = Math.round((rental + o.fuel) * 25 / 100);
  const damageCustomer = Math.min(o.damage, o.excess), insurer = o.damage - damageCustomer;
  const due = rental + o.fuel + vat + damageCustomer;
  const fromDeposit = Math.min(o.deposit, due), refund = o.deposit - fromDeposit, receivable = due - fromDeposit;
  return { extra, rental, vat, due, damageCustomer, insurer, refund, receivable, lines: nz([
    { account: ACCOUNTS.deposit, amount: o.deposit }, { account: ACCOUNTS.receivable, amount: receivable }, { account: o.bank, amount: -refund },
    { account: ACCOUNTS.rental, amount: -rental }, { account: ACCOUNTS.fuel, amount: -o.fuel }, { account: ACCOUNTS.vat25, amount: -vat },
    { account: ACCOUNTS.damage, amount: -damageCustomer }, { account: ACCOUNTS.insurer, amount: insurer }, { account: ACCOUNTS.insurance, amount: -insurer }]) };
}
export const depositLines = (amount: number, bank: number): L[] => nz([{ account: bank, amount }, { account: ACCOUNTS.deposit, amount: -amount }]);
export const insurerPaidLines = (amount: number, bank: number): L[] => [{ account: bank, amount }, { account: ACCOUNTS.insurer, amount: -amount }];
/** Beläggning i procent: uthyrda dygn av dygnen i perioden */
export const utilization = (rentedDays: number, periodDays: number) => (periodDays > 0 ? Math.round(Math.min(rentedDays, periodDays) * 1000 / periodDays) / 10 : 0);
