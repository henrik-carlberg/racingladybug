// Tandtekniskt laboratorium (ren logik). Belopp i öre.
// Tandtekniska arbeten är undantagna från moms (även guld och legeringar i arbetet) och redovisas i ruta 42. Leveranserna
// faktureras kliniken månadsvis. Omgörningar inom två års garanti bekostas ur en garantiavsättning som görs vid leverans.
export const ACCOUNTS = { revenue: 3216, provision: 2220, warranty: 6995, receivable: 1510 } as const;
export const WARRANTY_YEARS = 2;

type L = { account: number; amount: number };
const nz = (l: L[]) => l.filter((x) => x.amount !== 0);

export const provisionOf = (price: number, pct: number) => Math.round(price * pct / 100);
export const provisionLines = (amount: number): L[] => nz([{ account: ACCOUNTS.warranty, amount }, { account: ACCOUNTS.provision, amount: -amount }]);
/** Utnyttjad eller upplöst avsättning */
export const releaseLines = (amount: number): L[] => nz([{ account: ACCOUNTS.provision, amount }, { account: ACCOUNTS.warranty, amount: -amount }]);
export const statementLines = (total: number): L[] => nz([{ account: ACCOUNTS.receivable, amount: total }, { account: ACCOUNTS.revenue, amount: -total }]);
export function warrantyEnds(delivered: string) {
  const [y, m, d] = delivered.split('-').map(Number); const dt = new Date(Date.UTC(y + WARRANTY_YEARS, m - 1, d));
  if (dt.getUTCMonth() !== m - 1) dt.setUTCDate(0);
  return dt.toISOString().slice(0, 10);
}
