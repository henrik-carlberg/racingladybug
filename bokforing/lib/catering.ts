// Catering (ren logik). Belopp i öre.
// Mat som levereras och serveras är en cateringtjänst med 12 % moms – servering och personal som ingår i tjänsten följer maten.
// Alkoholhaltiga drycker och separat uthyrning av utrustning (tält, möbler, porslin) har 25 % moms.
// Förskott (handpenning) momsredovisas när det betalas, fördelat på momssatserna i samma proportion som beställningen.
// Ersättning för utrustning som inte kommit tillbaka är skadestånd utan moms.
export const ACCOUNTS = { food: 3141, drinks: 3142, equipment: 3143, loss: 3144, advance: 2420, foodCost: 4017, vat12: 2621, vat25: 2611, inVat: 2641, receivable: 1510 } as const;
export const FOOD_COST_WARN_PCT = 35;
export const DEPOSIT_WARN_DAYS = 7;

type L = { account: number; amount: number };
const nz = (l: L[]) => l.filter((x) => x.amount !== 0);
export type Order = { food: number; drinks: number; equipment: number };

export function orderTotals(o: Order) {
  const vat12 = Math.round(o.food * 12 / 100), vat25 = Math.round((o.drinks + o.equipment) * 25 / 100);
  return { vat12, vat25, gross: o.food + o.drinks + o.equipment + vat12 + vat25 };
}
/** Handpenningen fördelad på momssatserna i beställningens proportion */
export function depositSplit(o: Order, pct: number) {
  const t = orderTotals(o);
  const gross = Math.round(t.gross * pct / 100);
  const g12 = t.gross ? Math.round(gross * (o.food + t.vat12) / t.gross) : 0, g25 = gross - g12;
  const vat12 = Math.round(g12 * 12 / 112), vat25 = Math.round(g25 * 20 / 100);
  return { gross, vat12, vat25, net: gross - vat12 - vat25 };
}
export function depositLines(d: { gross: number; vat12: number; vat25: number; net: number }, bank: number): L[] {
  return nz([{ account: bank, amount: d.gross }, { account: ACCOUNTS.advance, amount: -d.net }, { account: ACCOUNTS.vat12, amount: -d.vat12 }, { account: ACCOUNTS.vat25, amount: -d.vat25 }]);
}
/** Slutfaktura: hela beställningen, minus det som redan momsats och betalats som förskott */
export function invoiceLines(o: Order, dep: { gross: number; vat12: number; vat25: number; net: number }) {
  const t = orderTotals(o);
  return { gross: t.gross, due: t.gross - dep.gross, lines: nz([{ account: ACCOUNTS.receivable, amount: t.gross - dep.gross }, { account: ACCOUNTS.advance, amount: dep.net }, { account: ACCOUNTS.food, amount: -o.food },
    { account: ACCOUNTS.drinks, amount: -o.drinks }, { account: ACCOUNTS.equipment, amount: -o.equipment }, { account: ACCOUNTS.vat12, amount: -(t.vat12 - dep.vat12) }, { account: ACCOUNTS.vat25, amount: -(t.vat25 - dep.vat25) }]) };
}
export function costLines(gross: number, rate: number, bank: number) {
  const vat = Math.round(gross * rate / (100 + rate));
  return { net: gross - vat, vat, lines: nz([{ account: ACCOUNTS.foodCost, amount: gross - vat }, { account: ACCOUNTS.inVat, amount: vat }, { account: bank, amount: -gross }]) };
}
export const lossLines = (amount: number): L[] => [{ account: ACCOUNTS.receivable, amount }, { account: ACCOUNTS.loss, amount: -amount }];
/** Råvarukostnad i procent av matintäkten (en decimal) */
export const foodCostPct = (cost: number, food: number) => (food <= 0 ? 0 : Math.round(cost / food * 1000) / 10);
