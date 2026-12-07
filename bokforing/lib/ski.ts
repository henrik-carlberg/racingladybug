// Skidanläggning (ren logik). Belopp i öre.
// Liftkort är personbefordran med 6 % moms. Uthyrning och skidskola har 25 %. Säsongskort säljs i förskott och intäktsförs jämnt december–april.
export const ACCOUNTS = { lift: 3163, other: 3164, deferred: 2482, snow: 4018, vat6: 2631, vat25: 2611, inVat: 2641 } as const;
export const SEASON = [12, 1, 2, 3, 4];

type L = { account: number; amount: number };
const nz = (l: L[]) => l.filter((x) => x.amount !== 0);
export const vat6In = (g: number) => Math.round(g * 6 / 106);
export const vat25In = (g: number) => Math.round(g * 20 / 100);

/** Säsong 2026 är december 2026 – april 2027 */
export const seasonMonths = (season: number) => SEASON.map((m) => `${m === 12 ? season : season + 1}-${String(m).padStart(2, '0')}`);
export const seasonStart = (season: number) => `${season}-12-01`;
export const currentSeason = (t: string) => { const y = Number(t.slice(0, 4)), m = Number(t.slice(5, 7)); return m <= 4 ? y - 1 : y; };

export function dayLines({ lift, rental, school, bank }: { lift: number; rental: number; school: number; bank: number }) {
  const v6 = vat6In(lift), v25 = vat25In(rental + school);
  return { vat6: v6, vat25: v25, lines: nz([{ account: bank, amount: lift + rental + school }, { account: ACCOUNTS.lift, amount: -(lift - v6) }, { account: ACCOUNTS.other, amount: -(rental + school - v25) },
    { account: ACCOUNTS.vat6, amount: -v6 }, { account: ACCOUNTS.vat25, amount: -v25 }]) };
}
export function passLines(gross: number, bank: number) {
  const vat = vat6In(gross);
  return { vat, net: gross - vat, lines: [{ account: bank, amount: gross }, { account: ACCOUNTS.deferred, amount: -(gross - vat) }, { account: ACCOUNTS.vat6, amount: -vat }] as L[] };
}
export const recognizeLines = (amount: number): L[] => [{ account: ACCOUNTS.deferred, amount }, { account: ACCOUNTS.lift, amount: -amount }];
export function snowLines(gross: number, bank: number) {
  const vat = vat25In(gross);
  return { vat, lines: [{ account: ACCOUNTS.snow, amount: gross - vat }, { account: ACCOUNTS.inVat, amount: vat }, { account: bank, amount: -gross }] as L[] };
}
export const perDay = (cost: number, days: number) => (days <= 0 ? 0 : Math.round(cost / days));
