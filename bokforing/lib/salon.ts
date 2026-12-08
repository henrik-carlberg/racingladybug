// Frisörsalong (ren logik). Belopp i öre.
// Behandlingar och produkter har 25 % moms. Dricks som kunden betalar med kort tillhör personalen: den bokas som skuld (2830) och
// redovisas i lönen – när lönen bokats nollas skulden mot lönekostnaden. Uteblivet besök som debiteras är skadestånd utan moms.
// Stolhyra till egenföretagare (25 % moms) faktureras per månad på samma sätt som i tatueringsstudion; F-skatten kontrolleras årligen.
export const ACCOUNTS = { services: 3235, products: 3236, noShow: 3237, chair: 3041, tips: 2830, salary: 7210, stock: 1459, stockChange: 4038, purchases: 4037,
  vat25: 2611, inVat: 2641, receivable: 1510 } as const;

type L = { account: number; amount: number };
const nz = (l: L[]) => l.filter((x) => x.amount !== 0);
export const vat25In = (g: number) => Math.round(g * 20 / 100);

/** Dagskassa: behandlingar, produkter och dricks (kort) – allt inklusive moms utom dricksen */
export function dayLines({ services, products, tips, bank }: { services: number; products: number; tips: number; bank: number }) {
  const sv = vat25In(services), pv = vat25In(products);
  return { vat: sv + pv, lines: nz([{ account: bank, amount: services + products + tips }, { account: ACCOUNTS.services, amount: -(services - sv) }, { account: ACCOUNTS.products, amount: -(products - pv) },
    { account: ACCOUNTS.vat25, amount: -(sv + pv) }, { account: ACCOUNTS.tips, amount: -tips }]) };
}
/** Dricksen redovisas i lönen: skulden nollas mot lönekostnaden (lönen bokas brutto inklusive dricks) */
export const tipsToPayrollLines = (amount: number): L[] => nz([{ account: ACCOUNTS.tips, amount }, { account: ACCOUNTS.salary, amount: -amount }]);
/** Avgift för uteblivet besök: kunden hade rätt till tjänsten, så avgiften behandlas som betalning för den med 25 % moms (jfr C-295/17 MEO) */
export function noShowLines(gross: number, bank: number) {
  const vat = vat25In(gross);
  return { vat, lines: nz([{ account: bank, amount: gross }, { account: ACCOUNTS.noShow, amount: -(gross - vat) }, { account: ACCOUNTS.vat25, amount: -vat }]) };
}
export function purchaseLines(gross: number, bank: number) {
  const vat = vat25In(gross);
  return { vat, lines: nz([{ account: ACCOUNTS.purchases, amount: gross - vat }, { account: ACCOUNTS.inVat, amount: vat }, { account: bank, amount: -gross }]) };
}
/** Inventering: lagret justeras till räknat värde mot lagerförändring */
export const countLines = (book: number, counted: number): L[] => nz([{ account: ACCOUNTS.stock, amount: counted - book }, { account: ACCOUNTS.stockChange, amount: book - counted }]);
export function chairLines(net: number) {
  const vat = Math.round(net * 25 / 100);
  return { vat, gross: net + vat, lines: nz([{ account: ACCOUNTS.receivable, amount: net + vat }, { account: ACCOUNTS.chair, amount: -net }, { account: ACCOUNTS.vat25, amount: -vat }]) };
}
export const prevMonth = (iso: string) => { const [y, m] = iso.split('-').map(Number); return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`; };
