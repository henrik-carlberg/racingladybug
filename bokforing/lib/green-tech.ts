// Skattereduktion för installation av grön teknik (Skatteverket): procent av kostnaden för arbete och material,
// högst 50 000 kr per person och år. Utföraren drar av på fakturan och ansöker om utbetalning senast 31 januari året efter slutbetalningen. Ren logik, öre.

export type GreenCategory = 'solar' | 'storage' | 'charging';
export const GREEN_RATES: Record<GreenCategory, { label: string; pct: number }> = {
  solar: { label: 'Nätanslutet solcellssystem', pct: 15 },
  storage: { label: 'Lagring av egenproducerad el', pct: 50 },
  charging: { label: 'Laddningspunkt till elfordon', pct: 50 },
};
export const GREEN_MAX_PER_YEAR = 5000000;
export const GREEN_ACCOUNT = 1513;

/** Avdraget på fakturan, avrundat nedåt till hela kronor och begränsat av vad köparen har kvar av årets tak */
export function greenReduction(category: GreenCategory, cost: number, usedThisYear: number): { reduction: number; capped: boolean } {
  const full = Math.floor((cost * GREEN_RATES[category].pct) / 100 / 100) * 100;
  const left = Math.max(0, GREEN_MAX_PER_YEAR - usedThisYear);
  const reduction = Math.min(full, Math.floor(left / 100) * 100);
  return { reduction, capped: reduction < full };
}

/** Sista dag för ansökan om utbetalning */
export const requestDeadline = (paidOn: string) => `${Number(paidOn.slice(0, 4)) + 1}-01-31`;

/** Personnummer ÅÅÅÅMMDDNNNN med kontrollsiffra */
export function validPnr(pnr: string): boolean {
  const d = pnr.replace(/\D/g, '');
  if (d.length !== 12) return false;
  const s = d.slice(2);
  let sum = 0;
  for (let i = 0; i < 10; i++) { let v = Number(s[i]) * (i % 2 === 0 ? 2 : 1); if (v > 9) v -= 9; sum += v; }
  return sum % 10 === 0;
}
