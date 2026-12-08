// Massage och friskvård (ren logik). Belopp i öre.
// Behandlingar har 25 % moms. Klippkort för en bestämd behandling är enfunktionsvoucher: momsen redovisas vid försäljningen och nettot
// intäktsförs per klipp (2833); när kortet gått ut intäktsförs resten. Kunder som betalar via friskvårdsportaler (arbetsgivarens
// friskvårdsbidrag) blir en fordran på portalen (1514) som avräknas mot utbetalningen; portalens avgift är en kostnad med moms.
// Bara behandlingar som räknas som skattefri friskvård får betalas via portal.
export const ACCOUNTS = { treatments: 3242, deferred: 2833, portal: 1514, fee: 6061, vat25: 2611, inVat: 2641 } as const;
export const TREATMENTS = {
  classic: { label: 'Klassisk massage', wellness: true }, sport: { label: 'Idrottsmassage', wellness: true }, chair: { label: 'Stolmassage', wellness: true },
  zone: { label: 'Zonterapi', wellness: true }, facial: { label: 'Ansiktsbehandling (inte friskvård)', wellness: false }, spa: { label: 'Spabehandling (inte friskvård)', wellness: false },
} as const;
export type Treatment = keyof typeof TREATMENTS;
export const CARD_MONTHS = 12;

type L = { account: number; amount: number };
const nz = (l: L[]) => l.filter((x) => x.amount !== 0);
export const vat25In = (g: number) => Math.round(g * 20 / 100);

/** Behandling: betald direkt (bank) eller via portal (fordran) */
export function treatmentLines(gross: number, viaPortal: boolean, bank: number) {
  const vat = vat25In(gross);
  return { vat, lines: nz([{ account: viaPortal ? ACCOUNTS.portal : bank, amount: gross }, { account: ACCOUNTS.treatments, amount: -(gross - vat) }, { account: ACCOUNTS.vat25, amount: -vat }]) };
}
export function cardLines(gross: number, viaPortal: boolean, bank: number) {
  const vat = vat25In(gross);
  return { vat, net: gross - vat, lines: nz([{ account: viaPortal ? ACCOUNTS.portal : bank, amount: gross }, { account: ACCOUNTS.deferred, amount: -(gross - vat) }, { account: ACCOUNTS.vat25, amount: -vat }]) };
}
/** Värdet av ett klipp; sista klippet tar resten */
export const clipValue = (net: number, clips: number, used: number) => (used >= clips - 1 ? net - Math.round(net / clips) * (clips - 1) : Math.round(net / clips));
export const recognizeLines = (amount: number): L[] => nz([{ account: ACCOUNTS.deferred, amount }, { account: ACCOUNTS.treatments, amount: -amount }]);
/** Portalens utbetalning: fordran minskar med sålt belopp, avgiften (inkl. moms) är kostnad */
export function settleLines(gross: number, fee: number, bank: number) {
  if (fee > gross) throw new Error('Avgiften är större än det sålda beloppet');
  const feeVat = vat25In(fee);
  return { payout: gross - fee, lines: nz([{ account: bank, amount: gross - fee }, { account: ACCOUNTS.fee, amount: fee - feeVat }, { account: ACCOUNTS.inVat, amount: feeVat }, { account: ACCOUNTS.portal, amount: -gross }]) };
}
const addMonthsIso = (iso: string, n: number) => { const [y, m, d] = iso.split('-').map(Number); const t = new Date(Date.UTC(y, m - 1 + n, 1)); const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
  return new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), Math.min(d, last))).toISOString().slice(0, 10); };
export const expiresOn = (soldOn: string) => addMonthsIso(soldOn, CARD_MONTHS);
