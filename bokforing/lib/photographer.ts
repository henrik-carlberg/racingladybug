// Fotograf (ren logik). Belopp i öre.
// Fotouppdrag (bröllop, företag) har 25 % moms; handpenningen är ett förskott som momsbeläggs direkt.
// Fotografier som räknas som konstverk (tagna av fotografen, signerade, högst 30 exemplar) säljs med 12 % moms.
// Upplåtelse av rätt till bilder har 6 % moms – utom för reklam, som har 25 %. Licensen faktureras i förskott och intäktsförs över licenstiden.
// Uthyrning av utrustning har 25 % moms.
export const ACCOUNTS = { assignment: 3112, art: 3113, licence: 3114, licenceAd: 3115, rental: 3116, deposit: 2889, licenceDeferred: 2471, vat25: 2611, vat12: 2621, vat6: 2631, receivable: 1510 } as const;

type L = { account: number; amount: number };
const nz = (l: L[]) => l.filter((x) => x.amount !== 0);
const vat25In = (g: number) => Math.round(g * 20 / 100);

export function depositLines(deposit: number, bank: number) {
  const vat = vat25In(deposit);
  return { vat, lines: [{ account: bank, amount: deposit }, { account: ACCOUNTS.deposit, amount: -(deposit - vat) }, { account: ACCOUNTS.vat25, amount: -vat }] };
}
export function deliverLines({ net, deposit }: { net: number; deposit: number }) {
  const vat = Math.round(net * 25 / 100), dv = vat25In(deposit);
  return { gross: net + vat, due: net + vat - deposit, lines: nz([{ account: ACCOUNTS.receivable, amount: net + vat - deposit }, { account: ACCOUNTS.deposit, amount: deposit - dv }, { account: ACCOUNTS.assignment, amount: -net }, { account: ACCOUNTS.vat25, amount: -(vat - dv) }]) };
}
export const licenceRate = (advertising: boolean) => (advertising ? 25 : 6);
export function licenceLines(net: number, advertising: boolean) {
  const vat = Math.round(net * licenceRate(advertising) / 100);
  return { vat, lines: [{ account: ACCOUNTS.receivable, amount: net + vat }, { account: ACCOUNTS.licenceDeferred, amount: -net }, { account: advertising ? ACCOUNTS.vat25 : ACCOUNTS.vat6, amount: -vat }] };
}
export const licenceRecognizeLines = (amount: number, advertising: boolean): L[] => [{ account: ACCOUNTS.licenceDeferred, amount }, { account: advertising ? ACCOUNTS.licenceAd : ACCOUNTS.licence, amount: -amount }];
export function saleLines(kind: 'art' | 'rental', gross: number, bank: number) {
  const vat = kind === 'art' ? Math.round(gross * 12 / 112) : vat25In(gross);
  return { vat, lines: [{ account: bank, amount: gross }, { account: kind === 'art' ? ACCOUNTS.art : ACCOUNTS.rental, amount: -(gross - vat) }, { account: kind === 'art' ? ACCOUNTS.vat12 : ACCOUNTS.vat25, amount: -vat }] };
}
/** Månad i (0-baserad) av months – avrundningen jämnas ut så att summan blir exakt total */
export const slice = (total: number, months: number, i: number) => Math.round(total * (i + 1) / months) - Math.round(total * i / months);
/** Sista dagen i licensmånad i */
export function periodEnd(start: string, i: number) {
  const [y, m, d] = start.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1 + i + 1, 1));
  const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
  // Klampas dagen (t.ex. start 31 jan) är månadens sista dag själva slutdagen; annars dagen före årsdagen
  if (d > last) { t.setUTCDate(last); } else { t.setUTCDate(d); t.setUTCDate(t.getUTCDate() - 1); }
  return t.toISOString().slice(0, 10);
}
