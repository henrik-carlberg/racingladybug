// Budgetuppföljning: avvikelser per konto som överstiger tröskeln ska förklaras. Belopp i öre, intäkter och kostnader som positiva tal.
export const isIncome = (account: number) => account < 4000;
export function variance(account: number, actual: number, budget: number) {
  const diff = actual - budget;
  const favorable = isIncome(account) ? diff >= 0 : diff <= 0;
  return { diff, pct: budget ? Math.round(diff / Math.abs(budget) * 1000) / 10 : null, favorable };
}
/** Flaggas när avvikelsen är minst beloppsgränsen och (om budget finns) minst procentgränsen */
export function flagged(account: number, actual: number, budget: number, pct: number, amount: number) {
  const v = variance(account, actual, budget);
  if (Math.abs(v.diff) < amount || v.diff === 0) return false;
  return v.pct == null || Math.abs(v.pct) >= pct;
}
