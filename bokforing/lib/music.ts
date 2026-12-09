// Musiker och artist. Gage för framträdanden faktureras med 6 % moms (utövande konstnärs framförande); agentens eller bokningsbolagets
// provision är en kostnad med 25 % moms. Upphovsrättsersättningar från STIM, SAMI m.fl. bokförs med 6 % moms eller utan moms beroende
// på ersättningens art. Merchandise köps till lager och säljs med 25 % moms; varukostnaden räknas med genomsnittspris. Ren logik, öre.
export const ACCOUNTS = { fees: 3250, royalties: 3251, royaltiesFree: 3253, merch: 3252, stock: 1464, cogs: 4044, agent: 6063, tour: 4045, receivable: 1510, payable: 2440, vat6: 2631, vat25: 2611, inVat: 2641 } as const;
type L = { account: number; amount: number };
const nz = (l: L[]) => l.filter((x) => x.amount !== 0);
export const vat25In = (g: number) => Math.round(g * 20 / 100);

/** Gage exklusive moms med agentens provision i tiondels procent av gaget */
export function gigLines(fee: number, agentTenths: number) {
  const vat = Math.round(fee * 6 / 100), commission = Math.round(fee * agentTenths / 1000), cvat = Math.round(commission * 25 / 100);
  return { vat, gross: fee + vat, commission, lines: nz([{ account: ACCOUNTS.receivable, amount: fee + vat }, { account: ACCOUNTS.fees, amount: -fee }, { account: ACCOUNTS.vat6, amount: -vat },
    { account: ACCOUNTS.agent, amount: commission }, { account: ACCOUNTS.inVat, amount: cvat }, { account: ACCOUNTS.payable, amount: -(commission + cvat) }]) };
}
export const paidLines = (gross: number, bank: number): L[] => nz([{ account: bank, amount: gross }, { account: ACCOUNTS.receivable, amount: -gross }]);
export function royaltyLines(net: number, rate: number, bank: number) {
  const vat = Math.round(net * rate / 100);
  return { vat, lines: nz([{ account: bank, amount: net + vat }, { account: rate ? ACCOUNTS.royalties : ACCOUNTS.royaltiesFree, amount: -net }, { account: ACCOUNTS.vat6, amount: -vat }]) };
}
export function merchBuyLines(gross: number, bank: number) {
  const vat = vat25In(gross);
  return { vat, net: gross - vat, lines: nz([{ account: ACCOUNTS.stock, amount: gross - vat }, { account: ACCOUNTS.inVat, amount: vat }, { account: bank, amount: -gross }]) };
}
export function merchSaleLines(gross: number, cogs: number, bank: number) {
  const vat = vat25In(gross);
  return { vat, lines: nz([{ account: bank, amount: gross }, { account: ACCOUNTS.merch, amount: -(gross - vat) }, { account: ACCOUNTS.vat25, amount: -vat }, { account: ACCOUNTS.cogs, amount: cogs }, { account: ACCOUNTS.stock, amount: -cogs }]) };
}
/** Genomsnittlig varukostnad för n av lagrets units; sista enheten tar resten av värdet */
export const avgCost = (value: number, units: number, n: number) => (n >= units ? value : Math.round(value * n / units));
export function tourCostLines(gross: number, rate: number, bank: number) {
  const vat = Math.round(gross * rate / (100 + rate));
  return { vat, net: gross - vat, lines: nz([{ account: ACCOUNTS.tour, amount: gross - vat }, { account: ACCOUNTS.inVat, amount: vat }, { account: bank, amount: -gross }]) };
}
/** Procent med en decimal som tiondelar, 0–50 % */
export function parsePct(s: string): number | null {
  const v = Number(String(s || '0').replace(/\s|%/g, '').replace(',', '.'));
  return Number.isFinite(v) && v >= 0 && v <= 50 ? Math.round(v * 10) : null;
}
