// Golfanläggning (ren logik). Belopp i öre.
// Årsavgift och greenfee är tillträde till en idrottsanläggning (6 % moms) när anläggningen drivs i bolagsform. Rangebollar likaså.
// Shop och uthyrning av golfbilar har 25 % moms.
// Årsavgiften faktureras i förskott och intäktsförs jämnt över säsongens månader (april–oktober).
export const ACCOUNTS = { membership: 3117, greenfee: 3118, shop: 3119, carts: 3120, range: 3121, deferred: 2472, vat6: 2631, vat25: 2611, receivable: 1510 } as const;
export const SEASON = [4, 5, 6, 7, 8, 9, 10];
export const MEMBER_LATE_DAYS = 30;

type L = { account: number; amount: number };
const nz = (l: L[]) => l.filter((x) => x.amount !== 0);
export const vat6In = (g: number) => Math.round(g * 6 / 106);
const vat25In = (g: number) => Math.round(g * 20 / 100);

export function membershipLines(gross: number) {
  const vat = vat6In(gross);
  return { vat, net: gross - vat, lines: [{ account: ACCOUNTS.receivable, amount: gross }, { account: ACCOUNTS.deferred, amount: -(gross - vat) }, { account: ACCOUNTS.vat6, amount: -vat }] };
}
export const paidLines = (gross: number, bank: number): L[] => [{ account: bank, amount: gross }, { account: ACCOUNTS.receivable, amount: -gross }];
/** Månadens andel: kvarvarande förskott delat på kvarvarande säsongsmånader (inkl. denna) */
export const seasonAmount = (remaining: number, monthsLeft: number) => (monthsLeft <= 0 ? 0 : Math.round(remaining / monthsLeft));
export const recognizeLines = (amount: number): L[] => [{ account: ACCOUNTS.deferred, amount }, { account: ACCOUNTS.membership, amount: -amount }];
export function dayLines({ greenfee, range, shop, carts, bank }: { greenfee: number; range: number; shop: number; carts: number; bank: number }) {
  const vg = vat6In(greenfee), vr = vat6In(range), vs = vat25In(shop), vc = vat25In(carts);
  return { vat: vg + vr + vs + vc, lines: nz([{ account: bank, amount: greenfee + range + shop + carts }, { account: ACCOUNTS.greenfee, amount: -(greenfee - vg) }, { account: ACCOUNTS.range, amount: -(range - vr) },
    { account: ACCOUNTS.shop, amount: -(shop - vs) }, { account: ACCOUNTS.carts, amount: -(carts - vc) }, { account: ACCOUNTS.vat6, amount: -(vg + vr) }, { account: ACCOUNTS.vat25, amount: -(vs + vc) }]) };
}
