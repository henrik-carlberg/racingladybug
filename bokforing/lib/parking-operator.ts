// Parkeringsbolag (ren logik). Belopp i öre.
// Upplåtelse av parkeringsplats i parkeringsverksamhet är momspliktig med 25 %.
// Kontrollavgift vid privat mark är ett avtalsvite (skadestånd) och därför utanför momsen.
// Månadskort betalas i förskott och intäktsförs per avslutad månad. Markhyran är en procent av P-avgifterna.
export const ACCOUNTS = { income: 3067, fines: 3993, finesReceivable: 1522, permitAdvance: 2428, vat: 2611, rent: 5012, payable: 2440, writeOff: 6353 } as const;
export const WRITE_OFF_DAYS = 90;

export const vatIn = (gross: number) => Math.round(gross * 20 / 100);
export const addMonths = (iso: string, n: number) => {
  const [y, m, d] = iso.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1 + n, 1));
  const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
  return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`;
};

export function dayLines(gross: number, bank: number) {
  const vat = vatIn(gross), net = gross - vat;
  return { vat, net, lines: [{ account: bank, amount: gross }, { account: ACCOUNTS.income, amount: -net }, { account: ACCOUNTS.vat, amount: -vat }] };
}
export function permitLines(gross: number, bank: number) {
  const vat = vatIn(gross), net = gross - vat;
  return { vat, net, lines: [{ account: bank, amount: gross }, { account: ACCOUNTS.permitAdvance, amount: -net }, { account: ACCOUNTS.vat, amount: -vat }] };
}
/** Nettointäkt för månadskortets avslutade månader per datum */
export function permitEarned(o: { start: string; months: number; net: number; date: string }) {
  let done = 0;
  while (done < o.months && addMonths(o.start, done + 1) <= o.date) done++;
  return Math.round(o.net * done / o.months);
}
export const permitRecognizeLines = (amount: number) => [{ account: ACCOUNTS.permitAdvance, amount }, { account: ACCOUNTS.income, amount: -amount }];
export const fineLines = (amount: number) => [{ account: ACCOUNTS.finesReceivable, amount }, { account: ACCOUNTS.fines, amount: -amount }];
export const finePaidLines = (amount: number, bank: number) => [{ account: bank, amount }, { account: ACCOUNTS.finesReceivable, amount: -amount }];
export const writeOffLines = (amount: number) => [{ account: ACCOUNTS.writeOff, amount }, { account: ACCOUNTS.finesReceivable, amount: -amount }];
export const rentOf = (base: number, pct: number) => Math.round(base * pct / 100);
export const rentLines = (rent: number) => [{ account: ACCOUNTS.rent, amount: rent }, { account: ACCOUNTS.payable, amount: -rent }];
export const prevMonth = (iso: string) => { const [y, m] = iso.split('-').map(Number); return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`; };
