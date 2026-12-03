// Arbetsrum i bostaden för enskild näringsidkare (Skatteverket, lokalkostnader):
// särskilt inrättad del av bostaden ger avdrag för skälig del av bostadskostnaden; annars schablonavdrag om arbetet i bostaden
// är minst 800 timmar per år – 2 000 kr om bostaden ägs av dig, make eller maka, 4 000 kr i bostadsrätt eller hyresrätt. Ren logik, öre.

export type Housing = 'owned' | 'rented';
export const SCHABLON: Record<Housing, number> = { owned: 200000, rented: 400000 };
export const MIN_HOURS = 800;

export function homeOfficeDeduction(o: { housing: Housing; dedicated: boolean; hours: number; roomArea?: number | null; totalArea?: number | null; costs: number }): { amount: number; method: 'dedicated' | 'schablon' | 'none'; share: number; reason: string } {
  if (o.dedicated) {
    if (!o.roomArea || !o.totalArea || o.roomArea <= 0 || o.totalArea <= 0 || o.roomArea > o.totalArea) return { amount: 0, method: 'none', share: 0, reason: 'Ange arbetsrummets och bostadens yta' };
    const share = o.roomArea / o.totalArea;
    return { amount: Math.round(o.costs * share), method: 'dedicated', share, reason: `Skälig del av bostadskostnaden (${Math.round(share * 1000) / 10} % av ytan)` };
  }
  if (o.hours < MIN_HOURS) return { amount: 0, method: 'none', share: 0, reason: `Schablonavdrag kräver minst ${MIN_HOURS} timmars arbete i bostaden (${o.hours} timmar)` };
  return { amount: SCHABLON[o.housing], method: 'schablon', share: 0, reason: o.housing === 'owned' ? 'Schablonavdrag, egen bostad' : 'Schablonavdrag, bostadsrätt eller hyresrätt' };
}
