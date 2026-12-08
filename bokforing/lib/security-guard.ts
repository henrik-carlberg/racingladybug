// Bevakningsföretag (ren logik). Belopp i öre.
// Bevakning per timme med OB-tillägg, larmutryckning med fast avgift och larmövervakning per månad – allt med 25 % moms.
// Väktare måste vara godkända av länsstyrelsen; ett utgånget godkännande spärrar uppdrag.
export const ACCOUNTS = { guarding: 3200, callout: 3201, monitoring: 3202, vat25: 2611, receivable: 1510 } as const;
export const EXPIRY_DAYS = 30;

type L = { account: number; amount: number };
const nz = (l: L[]) => l.filter((x) => x.amount !== 0);

export const guardingNet = (hours: number, obHours: number, rate: number, obPct: number) => Math.round(hours * rate + obHours * rate * obPct / 100);
export function invoiceLines(account: number, net: number) {
  const vat = Math.round(net * 25 / 100);
  return { vat, gross: net + vat, lines: nz([{ account: ACCOUNTS.receivable, amount: net + vat }, { account, amount: -net }, { account: ACCOUNTS.vat25, amount: -vat }]) };
}
export const authorizedOn = (expires: string, day: string) => expires >= day;
export function parseHours(s: string) { const v = Number(String(s).replace(',', '.')); return Number.isFinite(v) && v >= 0 && v <= 24 ? Math.round(v * 4) / 4 : null; }
