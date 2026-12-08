// Biodling och gårdsbutik (ren logik). Belopp i öre, vikt i kilo.
// Honung är livsmedel (12 % moms), ljus av bivax och pollineringstjänster till lantbrukare har 25 %. Levande bin och drottningar
// har 25 %, sockerfoder 12 % och varroabehandling 25 %. Kostnaden per samhälle fördelar gemensamma kostnader lika.
export const ACCOUNTS = { honey: 3175, candles: 3176, pollination: 3177, colonies: 4022, upkeep: 4023, vat12: 2621, vat25: 2611, inVat: 2641 } as const;
export const COSTS = { colony: ['Bisamhälle eller drottning', 25, 4022], feed: ['Sockerfoder', 12, 4023], treatment: ['Varroabehandling', 25, 4023], equipment: ['Utrustning och material', 25, 4023] } as const;
export type CostKind = keyof typeof COSTS;
export const TREATMENT_DAYS = 365;

type L = { account: number; amount: number };
const nz = (l: L[]) => l.filter((x) => x.amount !== 0);
export const vatIn = (gross: number, rate: number) => Math.round(gross * rate / (100 + rate));

export function saleLines(o: { honey: number; candles: number; pollination: number; bank: number }) {
  const hv = vatIn(o.honey, 12), cv = vatIn(o.candles, 25), pv = vatIn(o.pollination, 25);
  return { total: o.honey + o.candles + o.pollination, vat12: hv, vat25: cv + pv, lines: nz([
    { account: o.bank, amount: o.honey + o.candles + o.pollination },
    { account: ACCOUNTS.honey, amount: -(o.honey - hv) }, { account: ACCOUNTS.candles, amount: -(o.candles - cv) }, { account: ACCOUNTS.pollination, amount: -(o.pollination - pv) },
    { account: ACCOUNTS.vat12, amount: -hv }, { account: ACCOUNTS.vat25, amount: -(cv + pv) },
  ]) };
}
export function costLines(kind: CostKind, gross: number, bank: number) {
  const [, rate, account] = COSTS[kind]; const vat = vatIn(gross, rate);
  return { net: gross - vat, vat, lines: nz([{ account, amount: gross - vat }, { account: ACCOUNTS.inVat, amount: vat }, { account: bank, amount: -gross }]) };
}
/** Kostnad per samhälle (egna + lika del av gemensamma) och kostnad per kilo honung */
export function perHive<T extends { id: number; cost: number; kg: number }>(hives: T[], shared: number) {
  const n = hives.length, base = n ? Math.floor(shared / n) : 0;
  return hives.map((h, i) => { const cost = h.cost + base + (i < shared - base * n ? 1 : 0); return { ...h, total: cost, perKg: h.kg > 0 ? Math.round(cost / h.kg) : null }; });
}
