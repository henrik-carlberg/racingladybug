// Trädgårdsföretag (ren logik). Belopp i öre.
// Trädgårdsarbete åt privatpersoner (gräsklippning, häckklippning, ogräsrensning, lövkrattning) ger RUT, inte ROT. Växter och material ingår inte.
// Snöröjningsavtal med företag och föreningar betalas i förskott och intäktsförs över säsongen november–mars; extra utryckningar faktureras separat.
export const ACCOUNTS = { garden: 3148, plants: 3149, snow: 3150, deferred: 2477, rut: 1513, vat25: 2611, receivable: 1510 } as const;
export const SEASON = [11, 12, 1, 2, 3];
export const UNPAID_WARN_DAYS = 14;

type L = { account: number; amount: number };
const nz = (l: L[]) => l.filter((x) => x.amount !== 0);
const vat25In = (g: number) => Math.round(g * 20 / 100);

/** Säsongens månader: säsong 2026 är november 2026 – mars 2027 */
export const seasonMonths = (season: number) => SEASON.map((m) => `${m >= 11 ? season : season + 1}-${String(m).padStart(2, '0')}`);
export const seasonStart = (season: number) => `${season}-11-01`;
export const monthEndOf = (month: string) => { const [y, m] = month.split('-').map(Number); return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10); };
export const share = (remaining: number, left: number) => (left <= 0 ? 0 : Math.round(remaining / left));

export function jobLines({ labour, plants, rut }: { labour: number; plants: number; rut: number }) {
  const net = labour + plants, vat = Math.round(net * 25 / 100), gross = net + vat;
  return { net, vat, gross, lines: nz([{ account: ACCOUNTS.receivable, amount: gross - rut }, { account: ACCOUNTS.rut, amount: rut }, { account: ACCOUNTS.garden, amount: -labour },
    { account: ACCOUNTS.plants, amount: -plants }, { account: ACCOUNTS.vat25, amount: -vat }]) };
}
export function contractLines(gross: number) {
  const vat = vat25In(gross);
  return { vat, net: gross - vat, lines: [{ account: ACCOUNTS.receivable, amount: gross }, { account: ACCOUNTS.deferred, amount: -(gross - vat) }, { account: ACCOUNTS.vat25, amount: -vat }] };
}
export const recognizeLines = (amount: number): L[] => [{ account: ACCOUNTS.deferred, amount }, { account: ACCOUNTS.snow, amount: -amount }];
export function calloutLines(gross: number) {
  const vat = vat25In(gross);
  return { vat, lines: [{ account: ACCOUNTS.receivable, amount: gross }, { account: ACCOUNTS.snow, amount: -(gross - vat) }, { account: ACCOUNTS.vat25, amount: -vat }] };
}
export const paidLines = (gross: number, bank: number): L[] => [{ account: bank, amount: gross }, { account: ACCOUNTS.receivable, amount: -gross }];
