// Ändring av aktiekapitalet (aktiebolagslagen 12 och 20 kap.): fondemission, minskning och apportemission. Ren logik, öre.

export type CapitalChangeKind = 'bonus' | 'reduction' | 'in_kind';
export type ReductionPurpose = 'free_equity' | 'repayment' | 'loss';
export const KIND_LABELS: Record<CapitalChangeKind, string> = { bonus: 'Fondemission', reduction: 'Minskning av aktiekapitalet', in_kind: 'Apportemission' };
export const PURPOSE_LABELS: Record<ReductionPurpose, string> = { free_equity: 'Avsättning till fritt eget kapital', repayment: 'Återbetalning till aktieägarna', loss: 'Täckning av förlust' };
export const MIN_SHARE_CAPITAL = 2500000;
/** Fondemission får göras från fritt eget kapital (balanserat resultat) eller uppskrivningsfonden */
export const BONUS_SOURCES: Record<number, string> = { 2091: 'Balanserad vinst eller förlust', 2085: 'Uppskrivningsfond' };
export const REPAYMENT_ACCOUNT = 2893;

export interface Line { account: number; amount: number }

/** Bokföring när ändringen har registrerats hos Bolagsverket */
export function capitalChangeLines(c: { kind: CapitalChangeKind; amount: number; sourceAccount?: number | null; purpose?: ReductionPurpose | null; assetAccount?: number | null; assetValue?: number | null }): Line[] {
  if (c.kind === 'bonus') return [{ account: c.sourceAccount ?? 2091, amount: c.amount }, { account: 2081, amount: -c.amount }];
  if (c.kind === 'reduction') return [{ account: 2081, amount: c.amount }, { account: c.purpose === 'repayment' ? REPAYMENT_ACCOUNT : 2091, amount: -c.amount }];
  const value = c.assetValue ?? c.amount;
  const lines: Line[] = [{ account: c.assetAccount ?? 1220, amount: value }, { account: 2081, amount: -c.amount }];
  if (value > c.amount) lines.push({ account: 2097, amount: -(value - c.amount) });
  return lines;
}

/** Fördelning av nya aktier vid fondemission i förhållande till innehav. Måste gå jämnt ut. */
export function proRata(holders: { name: string; shares: number }[], newShares: number): { name: string; shares: number }[] | null {
  const total = holders.reduce((a, h) => a + h.shares, 0);
  if (!total || newShares <= 0) return null;
  const out = holders.map((h) => ({ name: h.name, shares: (h.shares * newShares) / total }));
  return out.every((o) => Number.isInteger(o.shares)) ? out : null;
}

/** Kontroller innan beslutet registreras */
export function validateChange(c: { kind: CapitalChangeKind; amount: number; newShares: number; freeEquity: number; shareCapital: number; totalShares: number; assetValue?: number | null }): string[] {
  const errs: string[] = [];
  if (c.kind === 'bonus' && c.amount > c.freeEquity) errs.push(`Det fria egna kapitalet räcker inte (${c.freeEquity / 100} kr)`);
  if (c.kind === 'reduction' && c.shareCapital - c.amount < MIN_SHARE_CAPITAL) errs.push('Aktiekapitalet får inte bli lägre än 25 000 kr');
  if (c.kind === 'in_kind') {
    if (c.newShares <= 0) errs.push('Ange antal nya aktier');
    if (c.assetValue == null || c.assetValue < c.amount) errs.push('Apportegendomens värde måste minst motsvara ökningen av aktiekapitalet');
    const quota = c.totalShares ? c.shareCapital / c.totalShares : 0;
    if (quota && c.newShares && Math.round(c.newShares * quota) !== c.amount) errs.push(`Ökningen ska vara antal aktier × kvotvärdet (${c.newShares} × ${quota / 100} kr)`);
  }
  return errs;
}
