// Bussbolag (ren logik). Belopp i öre.
// Beställningstrafik och avtalstrafik är persontransport med 6 % moms. Avtal med kommuner och regioner indexregleras: månadsbeloppet × aktuellt index / basindex.
// Bränsle och underhåll följs per buss. Körning över 9 timmar markeras för kontroll mot kör- och vilotidsreglerna.
export const ACCOUNTS = { charter: 3151, contract: 3152, fuel: 5643, maintenance: 5644, vat6: 2631, inVat: 2641, receivable: 1510 } as const;
export const DRIVE_LIMIT_HOURS = 9;
export const INVOICE_DAYS = 14;

type L = { account: number; amount: number };

export function tripLines(net: number, account: number = ACCOUNTS.charter) {
  const vat = Math.round(net * 6 / 100);
  return { vat, gross: net + vat, lines: [{ account: ACCOUNTS.receivable, amount: net + vat }, { account, amount: -net }, { account: ACCOUNTS.vat6, amount: -vat }] as L[] };
}
export const indexed = (base: number, baseIndex: number, index: number) => (baseIndex <= 0 ? base : Math.round(base * index / baseIndex));
export function costLines(gross: number, kind: 'fuel' | 'maintenance', bank: number) {
  const vat = Math.round(gross * 20 / 100);
  return { vat, lines: [{ account: kind === 'fuel' ? ACCOUNTS.fuel : ACCOUNTS.maintenance, amount: gross - vat }, { account: ACCOUNTS.inVat, amount: vat }, { account: bank, amount: -gross }] as L[] };
}
/** "345,67" → 345.67 (indextal med två decimaler) */
export function parseIndex(s: string): number | null {
  const v = Number(String(s).replace(/\s/g, '').replace(',', '.'));
  return Number.isFinite(v) && v > 0 && v < 100000 ? Math.round(v * 100) / 100 : null;
}
export const overDriveLimit = (hours: number) => hours > DRIVE_LIMIT_HOURS;
