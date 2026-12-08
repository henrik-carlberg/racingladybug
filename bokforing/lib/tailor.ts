// Skrädderi och ändringssömnad (ren logik). Belopp i öre.
// Måttbeställningar tas emot med förskott (moms vid betalningen, nettot som skuld 2497). Tyg som skräddaren köper in läggs i lager (1455) och kostnadsförs vid leverans;
// kundens eget tyg ingår inte. Leveransen intäktsförs med 25 % moms. Plagg som inte hämtas får säljas enligt lagen om rätt för
// näringsidkare att sälja gods som inte hämtats: kunden ska underrättas och plagget får säljas tidigast tre månader därefter.
// Det som blir över efter skräddarens fordran är en skuld till kunden (2498).
export const ACCOUNTS = { sales: 3225, fabric: 1455, cogs: 4036, deposit: 2497, surplus: 2498, vat25: 2611, inVat: 2641, receivable: 1510 } as const;
export const UNCOLLECTED_DAYS = 90;
export const NOTICE_MONTHS = 3;
export const KINDS = { measure: 'Måttbeställning', alteration: 'Ändring eller lagning' } as const;
export type Kind = keyof typeof KINDS;

type L = { account: number; amount: number };
const nz = (l: L[]) => l.filter((x) => x.amount !== 0);
export const vat25In = (g: number) => Math.round(g * 20 / 100);

/** Förskott: momsen redovisas när betalningen tas emot, nettot är en skuld till kunden */
export const depositLines = (amount: number, bank: number): L[] => { const v = vat25In(amount); return nz([{ account: bank, amount }, { account: ACCOUNTS.deposit, amount: -(amount - v) }, { account: ACCOUNTS.vat25, amount: -v }]); };
export function fabricLines(gross: number, bank: number) {
  const vat = vat25In(gross);
  return { vat, net: gross - vat, lines: nz([{ account: ACCOUNTS.fabric, amount: gross - vat }, { account: ACCOUNTS.inVat, amount: vat }, { account: bank, amount: -gross }]) };
}
/** Leverans: priset inklusive moms, förskottet avräknas; inköpt tyg kostnadsförs */
export function deliveryLines(price: number, deposit: number, fabric: number, bank: number) {
  if (deposit > price) throw new Error('Förskottet är större än priset');
  const vat = vat25In(price), dv = vat25In(deposit);
  return { vat, due: price - deposit, lines: nz([{ account: bank, amount: price - deposit }, { account: ACCOUNTS.deposit, amount: deposit - dv }, { account: ACCOUNTS.sales, amount: -(price - vat) },
    { account: ACCOUNTS.vat25, amount: -(vat - dv) }, { account: ACCOUNTS.cogs, amount: fabric }, { account: ACCOUNTS.fabric, amount: -fabric }]) };
}
/** Försäljning av ej uthämtat plagg: köpeskillingen plus förskottet täcker priset (intäkt med 25 % moms); det som blir över är kundens */
export function uncollectedSale(proceeds: number, price: number, deposit: number, fabric: number, bank: number) {
  const revenue = Math.min(price, proceeds + deposit), surplus = proceeds + deposit - revenue, vat = vat25In(revenue), dv = vat25In(deposit);
  return { vat, revenue, surplus, shortfall: price - revenue, lines: nz([{ account: bank, amount: proceeds }, { account: ACCOUNTS.deposit, amount: deposit - dv }, { account: ACCOUNTS.surplus, amount: -surplus },
    { account: ACCOUNTS.sales, amount: -(revenue - vat) }, { account: ACCOUNTS.vat25, amount: -(vat - dv) }, { account: ACCOUNTS.cogs, amount: fabric }, { account: ACCOUNTS.fabric, amount: -fabric }]) };
}
export const surplusPaidLines = (amount: number, bank: number): L[] => nz([{ account: ACCOUNTS.surplus, amount }, { account: bank, amount: -amount }]);
const addMonthsIso = (iso: string, n: number) => { const [y, m, d] = iso.split('-').map(Number); const t = new Date(Date.UTC(y, m - 1 + n, 1)); const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
  return new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), Math.min(d, last))).toISOString().slice(0, 10); };
/** Tidigaste dag plagget får säljas efter underrättelsen */
export const sellableFrom = (noticeOn: string) => addMonthsIso(noticeOn, NOTICE_MONTHS);
