// Tolkförmedling (ren logik). Belopp i öre.
// Tolktjänster är momspliktiga med 25 %. Arvodet räknas per timme; tidsspillan (väntan och restid) ersätts med halva timpriset,
// resekostnader vidarefaktureras. Frilanstolkar ska ha kontrollerad F-skatt – annars ska skatt dras och arbetsgivaravgifter betalas.
export type Kind = 'freelance' | 'employee';
export const KIND_LABELS: Record<Kind, string> = { freelance: 'Frilans (F-skatt)', employee: 'Anställd' };
export const ACCOUNTS = { receivable: 1510, sales: 3053, outVat: 2611 } as const;
export const WAITING_SHARE = 0.5;
export const F_TAX_VALID_DAYS = 365;

export const price = (o: { hours: number; waiting: number; rate: number; travel: number }) => Math.round(o.hours * o.rate + o.waiting * o.rate * WAITING_SHARE) + o.travel;
export const cost = (o: { hours: number; waiting: number; hourlyCost: number; travel: number }) => Math.round(o.hours * o.hourlyCost + o.waiting * o.hourlyCost * WAITING_SHARE) + o.travel;
export const contribution = (net: number, c: number) => ({ tb: net - c, pct: net ? Math.round((net - c) / net * 1000) / 10 : 0 });

export function invoiceLines(net: number) {
  const vat = Math.round(net * 25 / 100);
  return { vat, lines: [{ account: ACCOUNTS.receivable, amount: net + vat }, { account: ACCOUNTS.sales, amount: -net }, { account: ACCOUNTS.outVat, amount: -vat }] };
}

/** F-skatten är kontrollerad inom det senaste året (anställda kontrolleras inte) */
export function fTaxOk(kind: Kind, checkedOn: string | null, today: string) {
  if (kind === 'employee') return true;
  if (!checkedOn) return false;
  return (Date.parse(today) - Date.parse(checkedOn)) / 864e5 <= F_TAX_VALID_DAYS;
}
