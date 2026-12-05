// Camping och stugby (ren logik). Belopp i öre.
// Upplåtelse av campingplats och stuga är rumsuthyrning i hotellrörelse eller liknande: 12 % moms.
// Förskott ger momsplikt vid betalningen; nettot är skuld som intäktsförs per natt.
// Behållen avbokningsavgift är ersättning för att avtalet inte fullföljs (skadestånd) och därmed utanför momsen.
// El till säsongsgäster mäts med mätare och säljs med 25 % moms.
export type Kind = 'pitch' | 'cabin' | 'season';
export const KIND_LABELS: Record<Kind, string> = { pitch: 'Tältplats/husvagnsplats', cabin: 'Stuga', season: 'Säsongsplats' };
export const ACCOUNTS = { advance: 2426, lodging: 3058, power: 3059, cancelFee: 3995, vat12: 2621, vat25: 2611, receivable: 1510 } as const;
export const UNPAID_WARN_DAYS = 7;

const DAY = 86400000;
export const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / DAY);
export const vatIn = (gross: number, pct: number) => Math.round(gross * pct / (100 + pct));

/** Pris för vistelsen: per natt för tält och stuga, hela säsongspriset för säsongsplats */
export const stayPrice = (kind: Kind, price: number, nights: number) => (kind === 'season' ? price : price * nights);

/** Nettointäkt som hör till nätter som passerat per datum */
export function earnedBy(o: { arrive: string; depart: string; net: number; date: string }) {
  const nights = daysBetween(o.arrive, o.depart);
  const passed = Math.max(0, Math.min(nights, daysBetween(o.arrive, o.date)));
  return Math.round(o.net * passed / nights);
}

export function paymentLines(gross: number, bank: number) {
  const vat = vatIn(gross, 12), net = gross - vat;
  return { vat, net, lines: [{ account: bank, amount: gross }, { account: ACCOUNTS.vat12, amount: -vat }, { account: ACCOUNTS.advance, amount: -net }] };
}
export const recognizeLines = (amount: number) => [{ account: ACCOUNTS.advance, amount }, { account: ACCOUNTS.lodging, amount: -amount }];

/** Avbokning av betald bokning: momsen på förskottet återförs, avgiften är momsfri och resten betalas tillbaka */
export function cancelLines(o: { net: number; vat: number; recognized: number; fee: number; bank: number }) {
  const open = o.net - o.recognized;
  const lines: { account: number; amount: number }[] = [];
  if (open) lines.push({ account: ACCOUNTS.advance, amount: open });
  if (o.vat) lines.push({ account: ACCOUNTS.vat12, amount: o.vat });
  const refund = open + o.vat - o.fee;
  if (o.fee) lines.push({ account: ACCOUNTS.cancelFee, amount: -o.fee });
  if (refund) lines.push({ account: o.bank, amount: -refund });
  return { refund, lines };
}
/** Fakturerad el: förbrukning × pris per kWh (exkl. moms) plus 25 % moms */
export function powerLines(o: { from: number; to: number; kwhPrice: number }) {
  const kwh = o.to - o.from, net = kwh * o.kwhPrice, vat = Math.round(net * 25 / 100);
  return { kwh, net, vat, lines: [{ account: ACCOUNTS.receivable, amount: net + vat }, { account: ACCOUNTS.power, amount: -net }, { account: ACCOUNTS.vat25, amount: -vat }] };
}
export const overlaps = (a1: string, d1: string, a2: string, d2: string) => a1 < d2 && a2 < d1;
