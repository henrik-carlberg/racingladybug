// Foodtruck och glassbar (ren logik). Belopp i öre.
// Dagskassan delas på mat (12 %) och alkohol och övriga varor (25 %) per plats. På evenemang tar arrangören ut en fast platsavgift eller
// en andel av försäljningen; arrangörens faktura har 25 % moms. Råvaror köps till lager (1458) med 12 % moms; svinn skrivs av
// och vid inventering förs förbrukningen till kostnad.
export const ACCOUNTS = { food: 3243, goods: 3244, stock: 1458, cogs: 4042, waste: 4043, pitch: 5013, vat12: 2621, vat25: 2611, inVat: 2641 } as const;
export const FEE_KINDS = { fixed: 'Fast platsavgift', share: 'Andel av försäljningen', none: 'Ingen avgift' } as const;
export type FeeKind = keyof typeof FEE_KINDS;

type L = { account: number; amount: number };
const nz = (l: L[]) => l.filter((x) => x.amount !== 0);
export const vat12In = (g: number) => Math.round(g * 12 / 112);
export const vat25In = (g: number) => Math.round(g * 20 / 100);

export function dayLines({ food, goods, bank }: { food: number; goods: number; bank: number }) {
  const f = vat12In(food), g = vat25In(goods);
  return { vat: f + g, lines: nz([{ account: bank, amount: food + goods }, { account: ACCOUNTS.food, amount: -(food - f) }, { account: ACCOUNTS.goods, amount: -(goods - g) },
    { account: ACCOUNTS.vat12, amount: -f }, { account: ACCOUNTS.vat25, amount: -g }]) };
}
/** Arrangörens avgift exklusive moms: fast belopp eller andel (tiondels procent) av försäljningen exklusive moms */
export const feeNet = (kind: FeeKind, fixed: number, shareTenths: number, salesNet: number) => (kind === 'fixed' ? fixed : kind === 'share' ? Math.round(salesNet * shareTenths / 1000) : 0);
export function feeLines(net: number, bank: number) {
  const vat = Math.round(net * 25 / 100);
  return { vat, gross: net + vat, lines: nz([{ account: ACCOUNTS.pitch, amount: net }, { account: ACCOUNTS.inVat, amount: vat }, { account: bank, amount: -(net + vat) }]) };
}
export function purchaseLines(gross: number, rate: number, bank: number) {
  const vat = Math.round(gross * rate / (100 + rate));
  return { vat, net: gross - vat, lines: nz([{ account: ACCOUNTS.stock, amount: gross - vat }, { account: ACCOUNTS.inVat, amount: vat }, { account: bank, amount: -gross }]) };
}
export const wasteLines = (cost: number): L[] => nz([{ account: ACCOUNTS.waste, amount: cost }, { account: ACCOUNTS.stock, amount: -cost }]);
/** Inventering: det som inte finns kvar har förbrukats */
export const countLines = (book: number, counted: number): L[] => nz([{ account: ACCOUNTS.cogs, amount: book - counted }, { account: ACCOUNTS.stock, amount: counted - book }]);
export function parseShare(s: string): number | null {
  const v = Number(String(s).replace(/\s|%/g, '').replace(',', '.'));
  return Number.isFinite(v) && v >= 0 && v <= 100 ? Math.round(v * 10) : null;
}
