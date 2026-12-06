// Gym och träningscenter (ren logik). Belopp i öre.
// Tillträde till anläggning för idrottsutövning (gymkort) har 6 % moms. Personlig träning som säljs separat har 25 %.
// Kort betalas i förskott: momsen redovisas vid betalningen och nettot är en skuld som intäktsförs månad för månad.
// Uppehåll skjuter fram resterande månader. Vid uppsägning behålls pågående månad och resten betalas tillbaka.
export const ACCOUNTS = { membershipAdvance: 2424, ptAdvance: 2425, membershipIncome: 3056, ptIncome: 3057, vat6: 2631, vat25: 2611 } as const;
export const EXPIRY_WARN_DAYS = 30;
export const MAX_PAUSE = 6;

export const addMonths = (iso: string, n: number) => {
  const [y, m, d] = iso.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1 + n, 1));
  const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
  return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`;
};
/** Moms ur ett belopp inklusive moms */
export const vatIn = (gross: number, pct: 6 | 25) => Math.round(gross * pct / (100 + pct));
export const share = (total: number, parts: number, n: number) => Math.round(total * n / parts);
export const slice = (total: number, parts: number, done: number, count: number) => share(total, parts, done + count) - share(total, parts, done);

/** Antal hela månader som avslutats från nextDue till och med date (högst remaining) */
export function dueMonths(nextDue: string, date: string, remaining: number) {
  let k = 0;
  while (k < remaining && addMonths(nextDue, k) <= date) k++;
  return k;
}

export function membershipSaleLines(price: number, bank: number) {
  const vat = vatIn(price, 6), net = price - vat;
  return { vat, net, lines: [{ account: bank, amount: price }, { account: ACCOUNTS.vat6, amount: -vat }, { account: ACCOUNTS.membershipAdvance, amount: -net }] };
}
export function ptSaleLines(price: number, bank: number) {
  const vat = vatIn(price, 25), net = price - vat;
  return { vat, net, lines: [{ account: bank, amount: price }, { account: ACCOUNTS.vat25, amount: -vat }, { account: ACCOUNTS.ptAdvance, amount: -net }] };
}
export const recognizeLines = (amount: number) => [{ account: ACCOUNTS.membershipAdvance, amount }, { account: ACCOUNTS.membershipIncome, amount: -amount }];
export const ptUseLines = (amount: number) => [{ account: ACCOUNTS.ptAdvance, amount }, { account: ACCOUNTS.ptIncome, amount: -amount }];

/** Uppsägning: pågående månad intäktsförs, resterande månader betalas tillbaka med moms */
export function cancelPlan(o: { net: number; vat: number; months: number; consumed: number; started: boolean }) {
  const remaining = o.months - o.consumed;
  const keep = o.started && remaining > 0 ? 1 : 0;
  const refundMonths = remaining - keep;
  const recognize = slice(o.net, o.months, o.consumed, keep);
  const refundNet = slice(o.net, o.months, o.consumed + keep, refundMonths);
  const refundVat = slice(o.vat, o.months, o.consumed + keep, refundMonths);
  return { keep, refundMonths, recognize, refundNet, refundVat, refund: refundNet + refundVat };
}
export function refundLines(net: number, vat: number, bank: number) {
  const lines: { account: number; amount: number }[] = [{ account: ACCOUNTS.membershipAdvance, amount: net }];
  if (vat) lines.push({ account: ACCOUNTS.vat6, amount: vat });
  lines.push({ account: bank, amount: -(net + vat) });
  return lines;
}
