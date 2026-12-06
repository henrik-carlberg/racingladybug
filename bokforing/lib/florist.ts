// Blomsterbutik (ren logik). Belopp i öre.
// Blommor, växter och binderier (begravning, bröllop) har 25 % moms; binderiet redovisas på eget konto för uppföljning.
// Förmedlade ordrar via ett blomsternätverk: en order vi tar emot för leverans någon annanstans ger oss bara provisionen,
// resten är en skuld till nätverket. En order vi levererar åt nätverket är vår försäljning med en fordran på nätverket.
// Varje månad avräknas skuld mot fordran och nätverkets avgift.
// Svinn (vissnade blommor) skrivs av från lagret; över 15 % av försäljningen är en varningssignal.
export const ACCOUNTS = { store: 3086, arrangement: 3087, commission: 3088, networkSale: 3089, vat: 2611, networkDebt: 2887, networkReceivable: 1527, waste: 4011, stock: 1460, fee: 6090 } as const;
export const WASTE_WARN_PCT = 15;

type L = { account: number; amount: number };
const nz = (l: L[]) => l.filter((x) => x.amount !== 0);
export const vatIn = (gross: number) => Math.round(gross * 20 / 100);

export function dayLines({ store, arrangement, bank }: { store: number; arrangement: number; bank: number }) {
  const vs = vatIn(store), va = vatIn(arrangement);
  return { vat: vs + va, lines: nz([{ account: bank, amount: store + arrangement }, { account: ACCOUNTS.store, amount: -(store - vs) }, { account: ACCOUNTS.arrangement, amount: -(arrangement - va) }, { account: ACCOUNTS.vat, amount: -(vs + va) }]) };
}
export function outgoingLines({ gross, commission, bank }: { gross: number; commission: number; bank: number }) {
  const cv = vatIn(commission);
  return { debt: gross - commission, lines: nz([{ account: bank, amount: gross }, { account: ACCOUNTS.networkDebt, amount: -(gross - commission) }, { account: ACCOUNTS.commission, amount: -(commission - cv) }, { account: ACCOUNTS.vat, amount: -cv }]) };
}
export function incomingLines(gross: number) {
  const vat = vatIn(gross);
  return { vat, lines: [{ account: ACCOUNTS.networkReceivable, amount: gross }, { account: ACCOUNTS.networkSale, amount: -(gross - vat) }, { account: ACCOUNTS.vat, amount: -vat }] };
}
/** Avräkning: positivt net = nätverket betalar oss */
export function settleLines({ debt, receivable, fee, bank }: { debt: number; receivable: number; fee: number; bank: number }) {
  const net = receivable - debt - fee;
  return { net, lines: nz([{ account: ACCOUNTS.networkDebt, amount: debt }, { account: ACCOUNTS.networkReceivable, amount: -receivable }, { account: ACCOUNTS.fee, amount: fee }, { account: bank, amount: net }]) };
}
export const wasteLines = (cost: number): L[] => [{ account: ACCOUNTS.waste, amount: cost }, { account: ACCOUNTS.stock, amount: -cost }];
/** Svinn i procent av försäljningen exklusive moms (en decimal) */
export const wasteShare = (waste: number, salesNet: number) => salesNet > 0 ? Math.round(waste * 1000 / salesNet) / 10 : (waste > 0 ? 100 : 0);
