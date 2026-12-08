// Laddstationer (ren logik). Belopp i öre, energi i kWh.
// Laddning som kunden betalar direkt (app eller kort) har 25 % moms. Laddning via roamingoperatörer avräknas per månad: operatören
// betalar ut försäljningen minus sin avgift, som faktureras med moms. El köps per laddpunkt så att marginalen kan följas.
// Årsabonnemang faktureras i förskott och intäktsförs jämnt per månad (2832). Investeringsbidrag (t.ex. Klimatklivet) minskar
// laddpunktens anskaffningsvärde (1220).
export const ACCOUNTS = { direct: 3238, roaming: 3239, subscription: 3245, deferred: 2832, electricity: 4039, fee: 6060, asset: 1220, vat25: 2611, inVat: 2641, receivable: 1510 } as const;
export const SUB_MONTHS = 12;

type L = { account: number; amount: number };
const nz = (l: L[]) => l.filter((x) => x.amount !== 0);
export const vat25In = (g: number) => Math.round(g * 20 / 100);

export function directLines(gross: number, bank: number) {
  const vat = vat25In(gross);
  return { vat, lines: nz([{ account: bank, amount: gross }, { account: ACCOUNTS.direct, amount: -(gross - vat) }, { account: ACCOUNTS.vat25, amount: -vat }]) };
}
/** Roamingavräkning: försäljning inkl. moms, operatörens avgift inkl. moms, utbetalt = försäljning − avgift */
export function roamingLines(sales: number, fee: number, bank: number) {
  if (fee > sales) throw new Error('Avgiften är större än försäljningen');
  const vat = vat25In(sales), feeVat = vat25In(fee);
  return { vat, payout: sales - fee, lines: nz([{ account: bank, amount: sales - fee }, { account: ACCOUNTS.roaming, amount: -(sales - vat) }, { account: ACCOUNTS.vat25, amount: -vat },
    { account: ACCOUNTS.fee, amount: fee - feeVat }, { account: ACCOUNTS.inVat, amount: feeVat }]) };
}
export function electricityLines(gross: number, bank: number) {
  const vat = vat25In(gross);
  return { vat, net: gross - vat, lines: nz([{ account: ACCOUNTS.electricity, amount: gross - vat }, { account: ACCOUNTS.inVat, amount: vat }, { account: bank, amount: -gross }]) };
}
export function investLines(gross: number, bank: number) {
  const vat = vat25In(gross);
  return { vat, net: gross - vat, lines: nz([{ account: ACCOUNTS.asset, amount: gross - vat }, { account: ACCOUNTS.inVat, amount: vat }, { account: bank, amount: -gross }]) };
}
export const grantLines = (amount: number, bank: number): L[] => nz([{ account: bank, amount }, { account: ACCOUNTS.asset, amount: -amount }]);
export function subscriptionLines(gross: number) {
  const vat = vat25In(gross);
  return { vat, net: gross - vat, lines: nz([{ account: ACCOUNTS.receivable, amount: gross }, { account: ACCOUNTS.deferred, amount: -(gross - vat) }, { account: ACCOUNTS.vat25, amount: -vat }]) };
}
/** Intjänat t.o.m. månaden: jämnt per månad från startmånaden, hela beloppet efter tolv månader */
export function earnedThrough(net: number, start: string, month: string) {
  const [sy, sm] = start.split('-').map(Number), [y, m] = month.split('-').map(Number);
  const done = Math.min(SUB_MONTHS, Math.max(0, (y - sy) * 12 + (m - sm) + 1));
  return done >= SUB_MONTHS ? net : Math.round(net * done / SUB_MONTHS);
}
export const recognizeLines = (amount: number): L[] => nz([{ account: ACCOUNTS.deferred, amount }, { account: ACCOUNTS.subscription, amount: -amount }]);
export function parseKwh(s: string): number | null {
  const v = Number(String(s).replace(/\s/g, '').replace(',', '.'));
  return Number.isFinite(v) && v > 0 && v < 1e8 ? Math.round(v * 10) / 10 : null;
}
/** Pris per kWh i öre */
export const perKwh = (amount: number, kwh: number) => (kwh > 0 ? Math.round(amount / kwh) : 0);
export const prevMonth = (iso: string) => { const [y, m] = iso.split('-').map(Number); return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`; };
