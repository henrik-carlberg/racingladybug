// Försäkringsvärden: jämförelse mellan försäkringsbelopp och egendomens återanskaffningsvärde och bokförda värde

export const COVERS = { inventarier: 'Inventarier, maskiner och IT', bilar: 'Bilar och transportmedel', byggnader: 'Byggnader', varulager: 'Varulager' } as const;
export type Covers = keyof typeof COVERS;
/** Anläggningskategori → försäkringsslag */
export const ASSET_COVERS: Record<string, Covers | null> = { datorer: 'inventarier', inventarier: 'inventarier', maskiner: 'inventarier', bilar: 'bilar', byggnader: 'byggnader', immateriella: null, goodwill: null };

/** Bokfört värde vid linjär avskrivning per månad */
export function bookValue(a: { cost: number; residual: number; lifeMonths: number; depStart: string }, today: string) {
  const months = Math.max(0, (Number(today.slice(0, 4)) - Number(a.depStart.slice(0, 4))) * 12 + Number(today.slice(5, 7)) - Number(a.depStart.slice(5, 7)) + 1);
  const dep = a.lifeMonths > 0 ? Math.min(a.cost - a.residual, Math.round(((a.cost - a.residual) * months) / a.lifeMonths)) : 0;
  return a.cost - dep;
}

export interface Exposure { covers: Covers; replacement: number; book: number; insured: number | null }
/** Underförsäkrad om försäkringsbeloppet understiger återanskaffningsvärdet; saknas försäkring helt flaggas det */
export function insuranceGaps(rows: Exposure[]) {
  return rows.map((r) => ({ ...r, missing: r.replacement > 0 && r.insured == null, under: r.insured != null && r.insured < r.replacement, gap: r.insured == null ? r.replacement : Math.max(0, r.replacement - r.insured) }));
}
