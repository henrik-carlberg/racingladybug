// Bageri och konditori (ren logik). Belopp i öre.
// Bröd, bakverk och caféservering är livsmedel med 12 % moms; övrigt (presentartiklar, kaffe på burk) 25 %.
// Grossistleveranser till butiker faktureras per månad och kund; osålt bröd som tas i retur dras av före faktureringen.
// Tårtbeställningar med handpenning: handpenningen är ett förskott som momsbeläggs direkt och intäktsförs när tårtan hämtas.
// Hämtas den inte behåller bageriet handpenningen enligt villkoren.
export const ACCOUNTS = { shop: 3090, cafe: 3091, other: 3092, wholesale: 3093, cake: 3094, vat12: 2621, vat25: 2611, receivable: 1510, deposit: 2888 } as const;

type L = { account: number; amount: number };
const nz = (l: L[]) => l.filter((x) => x.amount !== 0);
export const vat12In = (gross: number) => Math.round(gross * 12 / 112);
export const vat25In = (gross: number) => Math.round(gross * 20 / 100);

export function dayLines({ shop, cafe, other, bank }: { shop: number; cafe: number; other: number; bank: number }) {
  const vs = vat12In(shop), vc = vat12In(cafe), vo = vat25In(other);
  return { vat: vs + vc + vo, lines: nz([{ account: bank, amount: shop + cafe + other }, { account: ACCOUNTS.shop, amount: -(shop - vs) }, { account: ACCOUNTS.cafe, amount: -(cafe - vc) },
    { account: ACCOUNTS.other, amount: -(other - vo) }, { account: ACCOUNTS.vat12, amount: -(vs + vc) }, { account: ACCOUNTS.vat25, amount: -vo }]) };
}
export function wholesaleLines(net: number) {
  const vat = Math.round(net * 12 / 100);
  return { vat, lines: [{ account: ACCOUNTS.receivable, amount: net + vat }, { account: ACCOUNTS.wholesale, amount: -net }, { account: ACCOUNTS.vat12, amount: -vat }] };
}
export function depositLines(deposit: number, bank: number) {
  const vat = vat12In(deposit);
  return { vat, lines: [{ account: bank, amount: deposit }, { account: ACCOUNTS.deposit, amount: -(deposit - vat) }, { account: ACCOUNTS.vat12, amount: -vat }] };
}
export function cakePickupLines({ gross, deposit, bank }: { gross: number; deposit: number; bank: number }) {
  const vat = vat12In(gross), dv = vat12In(deposit);
  return { due: gross - deposit, lines: nz([{ account: bank, amount: gross - deposit }, { account: ACCOUNTS.deposit, amount: deposit - dv }, { account: ACCOUNTS.cake, amount: -(gross - vat) }, { account: ACCOUNTS.vat12, amount: -(vat - dv) }]) };
}
export function noShowLines(deposit: number) {
  const net = deposit - vat12In(deposit);
  return { net, lines: [{ account: ACCOUNTS.deposit, amount: net }, { account: ACCOUNTS.cake, amount: -net }] };
}
