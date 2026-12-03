// Gräsrotsfinansiering (ren logik). Belopp i öre.
// Belöning: förskott för en vara eller tjänst – försäljningen och momsen redovisas när pengarna tas emot (förskott, ruta 05 och 10–12).
// Är belöningarna inte levererade vid bokslutet periodiseras intäkten. Gåva utan motprestation: ingen moms.
// Lån: skuld till långivarna. Aktier: nyemission (kvotvärdet till aktiekapital, resten till överkursfond).
import { PREMIUM_FUND, SHARE_CAPITAL } from './share-instruments';

export type Kind = 'reward' | 'donation' | 'loan' | 'equity';
export const KIND_LABELS: Record<Kind, string> = { reward: 'Belöning (förköp)', donation: 'Gåva', loan: 'Lån', equity: 'Aktier' };
export const ACCOUNTS = { bank: 1930, fee: 6570, feeVat: 2641, donation: 3990, loan: 2390 } as const;
export const INCOME_ACCOUNT: Record<number, number> = { 25: 3001, 12: 3002, 6: 3003, 0: 3004 };
const VAT_ACCOUNT: Record<number, number> = { 25: 2611, 12: 2621, 6: 2631 };

/** Bokföring av plattformens utbetalning: insamlat brutto, avgift (med avdragsgill moms) och utbetalt netto */
export function settlementLines(o: { kind: Kind; raised: number; fee: number; feeVat: number; vatRate: number; shares: number; quotaValue: number }) {
  const payout = o.raised - o.fee;
  if (payout <= 0) throw new Error('Avgiften är större än det insamlade beloppet');
  const lines: { account: number; amount: number }[] = [{ account: ACCOUNTS.bank, amount: payout }];
  if (o.fee) { lines.push({ account: ACCOUNTS.fee, amount: o.fee - o.feeVat }); if (o.feeVat) lines.push({ account: ACCOUNTS.feeVat, amount: o.feeVat }); }
  let vat = 0;
  if (o.kind === 'reward') {
    vat = o.vatRate ? Math.round(o.raised * o.vatRate / (100 + o.vatRate)) : 0;
    lines.push({ account: INCOME_ACCOUNT[o.vatRate], amount: -(o.raised - vat) });
    if (vat) lines.push({ account: VAT_ACCOUNT[o.vatRate], amount: -vat });
  } else if (o.kind === 'donation') lines.push({ account: ACCOUNTS.donation, amount: -o.raised });
  else if (o.kind === 'loan') lines.push({ account: ACCOUNTS.loan, amount: -o.raised });
  else {
    const capital = o.shares * o.quotaValue;
    if (o.shares <= 0 || capital > o.raised) throw new Error('Antal aktier gånger kvotvärdet kan inte överstiga det insamlade beloppet');
    lines.push({ account: SHARE_CAPITAL, amount: -capital });
    if (o.raised - capital) lines.push({ account: PREMIUM_FUND, amount: -(o.raised - capital) });
  }
  return { lines, payout, vat };
}

/** Rak amortering per månad för lån från gräsrotsfinansiering */
export function loanPlan(principal: number, months: number, ratePct: number) {
  if (months <= 0) return [];
  const amort = Math.floor(principal / months);
  const out: { n: number; amortization: number; interest: number; balance: number }[] = [];
  let bal = principal;
  for (let n = 1; n <= months; n++) {
    const a = n === months ? bal : amort;
    const i = Math.round(bal * ratePct / 100 / 12);
    bal -= a;
    out.push({ n, amortization: a, interest: i, balance: bal });
  }
  return out;
}
