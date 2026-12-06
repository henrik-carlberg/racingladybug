// Optiker (ren logik). Belopp i öre.
// Synundersökning av legitimerad optiker är hälso- och sjukvård och därmed momsfri. Glasögon och kontaktlinser har 25 % moms.
// Regionens glasögonbidrag för barn och unga betalas direkt till optikern: kunden betalar resten och bidraget är en fordran på regionen.
// Momsen räknas på hela priset – bidraget är en del av betalningen för glasögonen.
// Linsabonnemang betalas i förskott; momsen redovisas vid betalningen och nettot intäktsförs per leverans.
export const ACCOUNTS = { exam: 3004, glasses: 3068, lenses: 3069, lensAdvance: 2423, region: 1523, vat: 2611 } as const;
export const SUBSIDY_WARN_DAYS = 30;

export const vatIn = (gross: number) => Math.round(gross * 20 / 100);
export const slice = (total: number, parts: number, done: number, count: number) => Math.round(total * (done + count) / parts) - Math.round(total * done / parts);

export function examLines(gross: number, bank: number) {
  return { net: gross, vat: 0, lines: [{ account: bank, amount: gross }, { account: ACCOUNTS.exam, amount: -gross }] };
}
export function glassesLines(o: { gross: number; subsidy: number; bank: number }) {
  const vat = vatIn(o.gross), net = o.gross - vat;
  const lines: { account: number; amount: number }[] = [];
  if (o.gross - o.subsidy) lines.push({ account: o.bank, amount: o.gross - o.subsidy });
  if (o.subsidy) lines.push({ account: ACCOUNTS.region, amount: o.subsidy });
  lines.push({ account: ACCOUNTS.glasses, amount: -net }, { account: ACCOUNTS.vat, amount: -vat });
  return { net, vat, lines };
}
export const subsidyPaidLines = (amount: number, bank: number) => [{ account: bank, amount }, { account: ACCOUNTS.region, amount: -amount }];
export function lensSaleLines(gross: number, bank: number) {
  const vat = vatIn(gross), net = gross - vat;
  return { net, vat, lines: [{ account: bank, amount: gross }, { account: ACCOUNTS.lensAdvance, amount: -net }, { account: ACCOUNTS.vat, amount: -vat }] };
}
export const deliveryLines = (amount: number) => [{ account: ACCOUNTS.lensAdvance, amount }, { account: ACCOUNTS.lenses, amount: -amount }];
