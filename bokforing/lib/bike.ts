// Cykelverkstad och uthyrning. Reparation av cyklar har reducerad moms 6 %; försäljning av cyklar och tillbehör 25 %, uthyrning 25 %.
// Depositionen vid uthyrning är skuld (2846) tills cykeln lämnas tillbaka; det som behålls för skador är skadestånd utan moms (3274).
// Hyrcyklarna är inventarier (1224) som skrivs av linjärt över 36 månader. Ren logik, öre.
export const ACCOUNTS = { repair: 3271, sales: 3272, rental: 3273, damage: 3274, deposit: 2846, fleet: 1224, depreciation: 7837, vat6: 2631, vat25: 2611, inVat: 2641 } as const;
export const DEP_MONTHS = 36;
type L = { account: number; amount: number };
const nz = (l: L[]) => l.filter((x) => x.amount !== 0);
export const vat6In = (g: number) => Math.round(g * 6 / 106);
export const vat25In = (g: number) => Math.round(g * 20 / 100);
export const vatIn = (g: number, rate: number) => (rate ? Math.round(g * rate / (100 + rate)) : 0);

/** Reparation (arbete och delar som ingår i reparationen) 6 % */
export function repairLines(gross: number, bank: number) {
  const vat = vat6In(gross);
  return { vat, lines: nz([{ account: bank, amount: gross }, { account: ACCOUNTS.repair, amount: -(gross - vat) }, { account: ACCOUNTS.vat6, amount: -vat }]) };
}
export function saleLines(gross: number, bank: number) {
  const vat = vat25In(gross);
  return { vat, lines: nz([{ account: bank, amount: gross }, { account: ACCOUNTS.sales, amount: -(gross - vat) }, { account: ACCOUNTS.vat25, amount: -vat }]) };
}
/** Uthyrning: hyran 25 % och depositionen som skuld */
export function rentLines(gross: number, deposit: number, bank: number) {
  const vat = vat25In(gross);
  return { vat, lines: nz([{ account: bank, amount: gross + deposit }, { account: ACCOUNTS.rental, amount: -(gross - vat) }, { account: ACCOUNTS.vat25, amount: -vat }, { account: ACCOUNTS.deposit, amount: -deposit }]) };
}
/** Återlämning: depositionen återbetalas, det som behålls för skador är skadestånd utan moms */
export function returnLines(deposit: number, kept: number, bank: number) {
  if (kept > deposit) throw new Error('Skadeavdraget är större än depositionen');
  return { refund: deposit - kept, lines: nz([{ account: ACCOUNTS.deposit, amount: deposit }, { account: ACCOUNTS.damage, amount: -kept }, { account: bank, amount: -(deposit - kept) }]) };
}
export function buyLines(gross: number, rate: number, bank: number) {
  const vat = vatIn(gross, rate);
  return { vat, net: gross - vat, lines: nz([{ account: ACCOUNTS.fleet, amount: gross - vat }, { account: ACCOUNTS.inVat, amount: vat }, { account: bank, amount: -gross }]) };
}
export function depreciatedThrough(cost: number, acquiredOn: string, month: string) {
  const [ay, am] = acquiredOn.split('-').map(Number), [y, m] = month.split('-').map(Number);
  const n = Math.min(DEP_MONTHS, Math.max(0, (y - ay) * 12 + (m - am) + 1));
  return n >= DEP_MONTHS ? cost : Math.round(cost * n / DEP_MONTHS);
}
export const depLines = (amount: number): L[] => nz([{ account: ACCOUNTS.depreciation, amount }, { account: ACCOUNTS.fleet, amount: -amount }]);
export const prevMonth = (iso: string) => { const [y, m] = iso.split('-').map(Number); return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`; };
