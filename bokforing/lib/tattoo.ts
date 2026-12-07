// Tatueringsstudio (ren logik). Belopp i öre.
// Handpenning för en bokad session är förskott för en bestämd tjänst och momsas när den betalas (25 %). Uteblir kunden behålls handpenningen
// som intäkt – momsen är redan redovisad. Eftervårdsprodukter har 25 % moms. Gästartister kan hyra stol enligt reglerna i hyrstolsmodulen.
export const ACCOUNTS = { tattoo: 3154, aftercare: 3155, chair: 3157, deposit: 2478, vat25: 2611, receivable: 1510 } as const;
export const DEPOSIT_STALE_DAYS = 90;

type L = { account: number; amount: number };
const nz = (l: L[]) => l.filter((x) => x.amount !== 0);
export const vat25In = (g: number) => Math.round(g * 20 / 100);

export function depositLines(gross: number, bank: number) {
  const vat = vat25In(gross);
  return { vat, lines: [{ account: bank, amount: gross }, { account: ACCOUNTS.deposit, amount: -(gross - vat) }, { account: ACCOUNTS.vat25, amount: -vat }] as L[] };
}
/** Session: kunden betalar priset minus handpenningen; handpenningen avräknas */
export function sessionLines({ gross, deposit, bank }: { gross: number; deposit: number; bank: number }) {
  const vat = vat25In(gross), dv = vat25In(deposit);
  return { due: gross - deposit, lines: nz([{ account: bank, amount: gross - deposit }, { account: ACCOUNTS.deposit, amount: deposit - dv }, { account: ACCOUNTS.tattoo, amount: -(gross - vat) }, { account: ACCOUNTS.vat25, amount: -(vat - dv) }]) };
}
export function noShowLines(deposit: number) {
  const net = deposit - vat25In(deposit);
  return { net, lines: [{ account: ACCOUNTS.deposit, amount: net }, { account: ACCOUNTS.tattoo, amount: -net }] as L[] };
}
export function saleLines(gross: number, bank: number) {
  const vat = vat25In(gross);
  return { vat, lines: [{ account: bank, amount: gross }, { account: ACCOUNTS.aftercare, amount: -(gross - vat) }, { account: ACCOUNTS.vat25, amount: -vat }] as L[] };
}
export function chairLines(net: number) {
  const vat = Math.round(net * 25 / 100);
  return { vat, lines: [{ account: ACCOUNTS.receivable, amount: net + vat }, { account: ACCOUNTS.chair, amount: -net }, { account: ACCOUNTS.vat25, amount: -vat }] as L[] };
}
