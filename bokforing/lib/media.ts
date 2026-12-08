// Podd- och mediaproduktion (ren logik). Belopp i öre.
// Annonser till svenska annonsörer har 25 % moms. Annonsörer i andra EU-länder med momsregistreringsnummer: omvänd skattskyldighet.
// Annonsörer utanför EU: ingen svensk moms (tjänsten omsätts utomlands). Sponsring per avsnitt faktureras i förskott och intäktsförs när avsnittet publiceras.
export const ACCOUNTS = { adsSe: 3168, adsEu: 3308, adsWorld: 3305, sponsor: 3169, deferred: 2484, freelance: 6550, vat25: 2611, inVat: 2641, receivable: 1510 } as const;
export const PUBLISH_WARN_DAYS = 30;
export type Kind = 'se' | 'eu' | 'world';
export const KINDS: Record<Kind, string> = { se: 'Sverige (25 % moms)', eu: 'EU-företag (omvänd skattskyldighet)', world: 'Utanför EU (ingen svensk moms)' };

type L = { account: number; amount: number };
const nz = (l: L[]) => l.filter((x) => x.amount !== 0);

export const vatOf = (kind: Kind, net: number) => (kind === 'se' ? Math.round(net * 25 / 100) : 0);
export function adLines(kind: Kind, net: number) {
  const vat = vatOf(kind, net), account = kind === 'se' ? ACCOUNTS.adsSe : kind === 'eu' ? ACCOUNTS.adsEu : ACCOUNTS.adsWorld;
  return { vat, gross: net + vat, lines: nz([{ account: ACCOUNTS.receivable, amount: net + vat }, { account, amount: -net }, { account: ACCOUNTS.vat25, amount: -vat }]) };
}
export function sponsorLines(kind: Kind, net: number) {
  const vat = vatOf(kind, net);
  return { vat, gross: net + vat, lines: nz([{ account: ACCOUNTS.receivable, amount: net + vat }, { account: ACCOUNTS.deferred, amount: -net }, { account: ACCOUNTS.vat25, amount: -vat }]) };
}
export const publishLines = (net: number): L[] => [{ account: ACCOUNTS.deferred, amount: net }, { account: ACCOUNTS.sponsor, amount: -net }];
export function feeLines(net: number, vatRegistered: boolean, bank: number) {
  const vat = vatRegistered ? Math.round(net * 25 / 100) : 0;
  return { vat, lines: nz([{ account: ACCOUNTS.freelance, amount: net }, { account: ACCOUNTS.inVat, amount: vat }, { account: bank, amount: -(net + vat) }]) };
}
/** EU-momsregistreringsnummer: landskod (inte SE) och 2–13 tecken */
export const validEuVat = (s: string) => /^(AT|BE|BG|CY|CZ|DE|DK|EE|EL|ES|FI|FR|HR|HU|IE|IT|LT|LU|LV|MT|NL|PL|PT|RO|SI|SK|XI)[0-9A-Z]{2,13}$/.test(s.replace(/[\s.-]/g, '').toUpperCase());
