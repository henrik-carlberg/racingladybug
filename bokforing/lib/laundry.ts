// Tvätteri och textilservice (ren logik). Belopp i öre.
// Tvätt och kemtvätt har 25 % moms. Betalas ordern vid inlämning är det ett förskott: momsen redovisas direkt och nettot intäktsförs vid uthämtning.
// Plagg som inte hämtats inom 90 dagar efter att de blivit klara får enligt villkoren tas om hand; ett förskott intäktsförs då.
// Hyrtextil (arbetskläder, mattor) faktureras per månad. Själva textilierna redovisas som inventarier i anläggningsregistret.
export const ACCOUNTS = { advance: 2427, laundry: 3074, rental: 3075, vat: 2611, receivable: 1510 } as const;
export const FORFEIT_DAYS = 90;

export const vatIn = (gross: number) => Math.round(gross * 20 / 100);
export function prepayLines(gross: number, bank: number) {
  const vat = vatIn(gross), net = gross - vat;
  return { vat, net, lines: [{ account: bank, amount: gross }, { account: ACCOUNTS.advance, amount: -net }, { account: ACCOUNTS.vat, amount: -vat }] };
}
export const recognizeLines = (net: number) => [{ account: ACCOUNTS.advance, amount: net }, { account: ACCOUNTS.laundry, amount: -net }];
export function pickupLines(gross: number, bank: number) {
  const vat = vatIn(gross), net = gross - vat;
  return { vat, net, lines: [{ account: bank, amount: gross }, { account: ACCOUNTS.laundry, amount: -net }, { account: ACCOUNTS.vat, amount: -vat }] };
}
export function rentalLines(net: number) {
  const vat = Math.round(net * 25 / 100);
  return { vat, lines: [{ account: ACCOUNTS.receivable, amount: net + vat }, { account: ACCOUNTS.rental, amount: -net }, { account: ACCOUNTS.vat, amount: -vat }] };
}
