// Fastighetsmäklare (ren logik). Belopp i öre.
// Köparens handpenning sätts in på mäklarens klientmedelskonto och är säljarens pengar – den får aldrig bokföras som intäkt.
// Vid tillträdet faktureras provisionen (och vidarefakturerad marknadsföring) med 25 % moms. Har säljaren godkänt kvittning
// tas fakturan ur handpenningen och resten betalas ut till säljaren; annars betalas hela handpenningen ut.
export const ACCOUNTS = { commission: 3125, ads: 3126, vat: 2611, receivable: 1510, clientBank: 1946, clientDebt: 2473 } as const;

type L = { account: number; amount: number };
const nz = (l: L[]) => l.filter((x) => x.amount !== 0);

export const commissionOf = ({ price, pct, fixed }: { price: number; pct: number | null; fixed: number | null }) => (fixed != null ? fixed : Math.round(price * (pct ?? 0) / 100));
export const depositLines = (amount: number): L[] => [{ account: ACCOUNTS.clientBank, amount }, { account: ACCOUNTS.clientDebt, amount: -amount }];
export function closeLines({ commission, ads, deposit, setOff, bank }: { commission: number; ads: number; deposit: number; setOff: boolean; bank: number }) {
  const vat = Math.round((commission + ads) * 25 / 100), gross = commission + ads + vat, offset = setOff ? Math.min(deposit, gross) : 0;
  return {
    vat, gross, offset, due: gross - offset, toSeller: deposit - offset,
    lines: nz([{ account: ACCOUNTS.receivable, amount: gross - offset }, { account: ACCOUNTS.commission, amount: -commission }, { account: ACCOUNTS.ads, amount: -ads }, { account: ACCOUNTS.vat, amount: -vat },
      { account: ACCOUNTS.clientDebt, amount: deposit }, { account: ACCOUNTS.clientBank, amount: -deposit }, { account: bank, amount: offset }]),
  };
}
export const refundLines = (deposit: number): L[] => [{ account: ACCOUNTS.clientDebt, amount: deposit }, { account: ACCOUNTS.clientBank, amount: -deposit }];
