// Gårdsmejeri (ren logik). Belopp i öre, vikt i kilo, mjölk i liter.
// Mjölk köps med 12 % moms. Ystad ost läggs i lager till tillverkningskostnaden och lagras tills den är mogen; efter godkänd
// kvalitetskontroll får den säljas med 12 % moms. Lagervärdet förs över till kostnad i takt med försäljningen, och en batch som
// inte godkänns skrivs ned.
export const ACCOUNTS = { milk: 4028, stock: 1460, stockChange: 4990, sales: 3199, vat12: 2621, inVat: 2641, receivable: 1510 } as const;

type L = { account: number; amount: number };
const nz = (l: L[]) => l.filter((x) => x.amount !== 0);

export function milkLines(net: number, bank: number) {
  const vat = Math.round(net * 12 / 100);
  return { vat, lines: nz([{ account: ACCOUNTS.milk, amount: net }, { account: ACCOUNTS.inVat, amount: vat }, { account: bank, amount: -(net + vat) }]) };
}
/** Ystning: tillverkningskostnaden förs till lager */
export const batchLines = (cost: number): L[] => nz([{ account: ACCOUNTS.stock, amount: cost }, { account: ACCOUNTS.stockChange, amount: -cost }]);
/** Lagervärde för sålda kilo; sista försäljningen tar resten */
export const costShare = (cost: number, kg: number, soldBefore: number, sellKg: number) => {
  const left = kg - soldBefore;
  return sellKg >= left - 1e-9 ? cost - Math.round(cost * soldBefore / kg) : Math.round(cost * (soldBefore + sellKg) / kg) - Math.round(cost * soldBefore / kg);
};
export function saleLines(net: number, cogs: number) {
  const vat = Math.round(net * 12 / 100);
  return { vat, gross: net + vat, lines: nz([{ account: ACCOUNTS.receivable, amount: net + vat }, { account: ACCOUNTS.sales, amount: -net }, { account: ACCOUNTS.vat12, amount: -vat },
    { account: ACCOUNTS.stockChange, amount: cogs }, { account: ACCOUNTS.stock, amount: -cogs }]) };
}
export const writeDownLines = (amount: number): L[] => nz([{ account: ACCOUNTS.stockChange, amount }, { account: ACCOUNTS.stock, amount: -amount }]);
export const readyOn = (made: string, days: number) => { const d = new Date(made + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + days); return d.toISOString().slice(0, 10); };
