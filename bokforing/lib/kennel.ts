// Kennel och hunduppfödning. Kostnader per kull (täckavgift, veterinär, foder) samlas som lager (1467) och blir varukostnad när
// valparna säljs, jämnt per valp. Handpenning vid reservation är förskott med 25 % moms; den räknas av vid försäljningen eller
// återbetalas. Avelsdjur är inventarier som skrivs av linjärt på fem år; vid försäljning bokas vinst eller förlust. Ren logik, öre.
export const ACCOUNTS = { puppies: 3260, wip: 1467, cogs: 4047, deposit: 2840, dogs: 1222, depreciation: 7832, gain: 3973, loss: 7973, vat25: 2611, inVat: 2641 } as const;
export const DEP_MONTHS = 60;
type L = { account: number; amount: number };
const nz = (l: L[]) => l.filter((x) => x.amount !== 0);
export const vat25In = (g: number) => Math.round(g * 20 / 100);

export function costLines(gross: number, rate: number, bank: number, account: number = ACCOUNTS.wip) {
  const vat = Math.round(gross * rate / (100 + rate));
  return { vat, net: gross - vat, lines: nz([{ account, amount: gross - vat }, { account: ACCOUNTS.inVat, amount: vat }, { account: bank, amount: -gross }]) };
}
export function depositLines(gross: number, bank: number) {
  const vat = vat25In(gross);
  return { vat, net: gross - vat, lines: nz([{ account: bank, amount: gross }, { account: ACCOUNTS.deposit, amount: -(gross - vat) }, { account: ACCOUNTS.vat25, amount: -vat }]) };
}
export const refundLines = (gross: number, net: number, bank: number): L[] => nz([{ account: ACCOUNTS.deposit, amount: net }, { account: ACCOUNTS.vat25, amount: gross - net }, { account: bank, amount: -gross }]);
/** Valpförsäljning: priset inklusive moms, med avräkning av handpenningen (som redan har sin moms) */
export function saleLines({ price, depositGross, depositNet, cogs, bank }: { price: number; depositGross: number; depositNet: number; cogs: number; bank: number }) {
  if (depositGross > price) throw new Error('Handpenningen är större än priset');
  const vat = vat25In(price), net = price - vat;
  return { vat, net, lines: nz([{ account: bank, amount: price - depositGross }, { account: ACCOUNTS.deposit, amount: depositNet }, { account: ACCOUNTS.puppies, amount: -net },
    { account: ACCOUNTS.vat25, amount: -(vat - (depositGross - depositNet)) }, { account: ACCOUNTS.cogs, amount: cogs }, { account: ACCOUNTS.wip, amount: -cogs }]) };
}
/** Kullens kostnad per valp; den sista valpen tar resten */
export const cogsOf = (cost: number, puppies: number, sold: number, cogsSoFar: number) => (sold + 1 >= puppies ? cost - cogsSoFar : Math.round(cost / puppies));
/** Ackumulerad avskrivning t.o.m. månaden: linjärt från anskaffningsmånaden över 60 månader */
export function depreciatedThrough(cost: number, acquiredOn: string, month: string) {
  const [ay, am] = acquiredOn.split('-').map(Number), [y, m] = month.split('-').map(Number);
  const n = Math.min(DEP_MONTHS, Math.max(0, (y - ay) * 12 + (m - am) + 1));
  return n >= DEP_MONTHS ? cost : Math.round(cost * n / DEP_MONTHS);
}
export const depLines = (amount: number): L[] => nz([{ account: ACCOUNTS.depreciation, amount }, { account: ACCOUNTS.dogs, amount: -amount }]);
/** Försäljning eller utrangering av avelsdjur: bokfört värde ut, vinst eller förlust mot nettopriset */
export function retireLines(book: number, price: number, bank: number) {
  const vat = vat25In(price), diff = price - vat - book;
  return { vat, diff, lines: nz([{ account: bank, amount: price }, { account: ACCOUNTS.dogs, amount: -book }, { account: ACCOUNTS.vat25, amount: -vat },
    { account: ACCOUNTS.gain, amount: diff > 0 ? -diff : 0 }, { account: ACCOUNTS.loss, amount: diff < 0 ? -diff : 0 }]) };
}
export const prevMonth = (iso: string) => { const [y, m] = iso.split('-').map(Number); return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`; };
