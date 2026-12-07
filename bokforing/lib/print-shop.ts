// Tryckeri (ren logik). Belopp i öre.
// Papper som går åt till ett jobb flyttas från lagret till pågående arbete (1472) när jobbet trycks; makulatur kostnadsförs direkt.
// Vid leverans faktureras jobbet och pappret kostnadsförs. Böcker och tidskrifter har 6 % moms, övriga trycksaker 25 %.
export const ACCOUNTS = { print: 3127, books: 3128, vat25: 2611, vat6: 2631, receivable: 1510, stock: 1460, wip: 1472, cost: 4010, spoilage: 4013 } as const;
export type Kind = 'print' | 'books';
export const SPOILAGE_WARN_PCT = 10;

type L = { account: number; amount: number };
const nz = (l: L[]) => l.filter((x) => x.amount !== 0);

export const rateOf = (kind: Kind) => (kind === 'books' ? 6 : 25);
export const printLines = ({ paper, spoilage }: { paper: number; spoilage: number }): L[] =>
  nz([{ account: ACCOUNTS.wip, amount: paper }, { account: ACCOUNTS.spoilage, amount: spoilage }, { account: ACCOUNTS.stock, amount: -(paper + spoilage) }]);
export function deliverLines({ net, kind, paper }: { net: number; kind: Kind; paper: number }) {
  const vat = Math.round(net * rateOf(kind) / 100);
  return { vat, gross: net + vat, lines: nz([{ account: ACCOUNTS.receivable, amount: net + vat }, { account: kind === 'books' ? ACCOUNTS.books : ACCOUNTS.print, amount: -net },
    { account: kind === 'books' ? ACCOUNTS.vat6 : ACCOUNTS.vat25, amount: -vat }, { account: ACCOUNTS.cost, amount: paper }, { account: ACCOUNTS.wip, amount: -paper }]) };
}
export const spoilagePct = (paper: number, spoilage: number) => (paper + spoilage > 0 ? Math.round(spoilage * 1000 / (paper + spoilage)) / 10 : 0);
