// Pantbank (ren logik). Belopp i öre.
// Lån mot pant är en finansiell tjänst utan moms. Ränta tas ut per påbörjad månad. Löses panten inte in eller lånet förlängs
// säljs den på auktion. Överskott efter lån, ränta och kostnader tillhör pantsättaren och är en skuld; lyfts det inte inom tre år
// tillfaller det pantbanken. Pantsättaren är inte personligt betalningsansvarig, så ett underskott är en kreditförlust.
export const ACCOUNTS = { loans: 1381, interest: 8311, loss: 6351, surplus: 2894, forfeited: 3991 } as const;
export const SURPLUS_YEARS = 3;
export const DUE_SOON_DAYS = 14;

/** Antal påbörjade månader mellan två datum (minst 1) */
export function monthsStarted(from: string, to: string) {
  const [fy, fm, fd] = from.split('-').map(Number), [ty, tm, td] = to.split('-').map(Number);
  let m = (ty - fy) * 12 + (tm - fm);
  if (td > fd) m += 1;
  return Math.max(1, m);
}
/** first = räntan löper från utbetalningen (minst en månad). Efter en förlängning tas ingen ny ränta samma dag. */
export const interest = (o: { principal: number; ratePct: number; from: string; to: string; first?: boolean }) =>
  (o.first === false && o.to <= o.from ? 0 : Math.round(o.principal * o.ratePct / 100 * monthsStarted(o.from, o.to)));

export const lendLines = (principal: number, bank: number) => [{ account: ACCOUNTS.loans, amount: principal }, { account: bank, amount: -principal }];

export function redeemLines(o: { principal: number; interest: number; bank: number }) {
  const l = [{ account: o.bank, amount: o.principal + o.interest }, { account: ACCOUNTS.loans, amount: -o.principal }];
  if (o.interest) l.push({ account: ACCOUNTS.interest, amount: -o.interest });
  return l;
}
export const extendLines = (interestAmount: number, bank: number) => [{ account: bank, amount: interestAmount }, { account: ACCOUNTS.interest, amount: -interestAmount }];

/** Auktion: proceeds = nettointäkt efter auktionskostnader */
export function auctionLines(o: { principal: number; interest: number; proceeds: number; bank: number }) {
  const lines: { account: number; amount: number }[] = [];
  if (o.proceeds) lines.push({ account: o.bank, amount: o.proceeds });
  const claim = o.principal + o.interest;
  if (o.proceeds >= claim) {
    const surplus = o.proceeds - claim;
    lines.push({ account: ACCOUNTS.loans, amount: -o.principal });
    if (o.interest) lines.push({ account: ACCOUNTS.interest, amount: -o.interest });
    if (surplus) lines.push({ account: ACCOUNTS.surplus, amount: -surplus });
    return { lines, surplus, loss: 0, interestCovered: o.interest };
  }
  const principalCovered = Math.min(o.principal, o.proceeds);
  const interestCovered = o.proceeds - principalCovered;
  const loss = o.principal - principalCovered;
  if (loss) lines.push({ account: ACCOUNTS.loss, amount: loss });
  lines.push({ account: ACCOUNTS.loans, amount: -o.principal });
  if (interestCovered) lines.push({ account: ACCOUNTS.interest, amount: -interestCovered });
  return { lines, surplus: 0, loss, interestCovered };
}

export const surplusLines = (surplus: number, how: 'paid' | 'forfeited', bank: number) =>
  [{ account: ACCOUNTS.surplus, amount: surplus }, { account: how === 'paid' ? bank : ACCOUNTS.forfeited, amount: -surplus }];

/** Datum då överskottet tillfaller pantbanken */
export const forfeitDate = (auctionedOn: string) => { const [y, m, d] = auctionedOn.split('-').map(Number); const last = new Date(Date.UTC(y + SURPLUS_YEARS, m, 0)).getUTCDate(); return `${y + SURPLUS_YEARS}-${String(m).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`; };

/** Lägg till månader med dagbegränsning (31 jan + 1 = 28/29 feb) */
export const addMonths = (iso: string, n: number) => { const [y, m, d] = iso.split('-').map(Number); const t = new Date(Date.UTC(y, m - 1 + n, 1)); const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate(); return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`; };
