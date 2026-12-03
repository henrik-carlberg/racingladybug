// Avräkning av utländsk skatt (lag 1986:468): utländsk skatt på inkomst som också beskattas i Sverige får räknas av
// mot den svenska skatten, högst med spärrbeloppet. Skatt utöver skatteavtalets nivå avräknas inte utan återkrävs från källstaten.
// Outnyttjat belopp får sparas och användas de närmast följande fem åren. Ren logik, öre.

export type ForeignKind = 'dividend' | 'interest' | 'royalty' | 'services' | 'other';
export const KIND_LABELS: Record<ForeignKind, string> = { dividend: 'Utdelning', interest: 'Ränta', royalty: 'Royalty', services: 'Tjänster', other: 'Övrigt' };
export const CARRY_YEARS = 5;
export const FOREIGN_TAX_ACCOUNT = 8920; // Skatt på årets resultat (utländsk skatt)

export interface Item { gross: number; withheld: number; treatyPct: number | null; refunded: number }

/** Den del av källskatten som får avräknas: högst skatteavtalets nivå. Resten ska återkrävas. */
export function creditable(i: Item): { creditable: number; excess: number } {
  const cap = i.treatyPct == null ? i.withheld : Math.round((i.gross * i.treatyPct) / 100);
  const c = Math.max(0, Math.min(i.withheld - i.refunded, cap));
  return { creditable: c, excess: Math.max(0, i.withheld - i.refunded - cap) };
}

export const MIN_LIMIT = 50000; // spärrbeloppet är lägst 500 kr (2 kap 9 §)
/** Spärrbelopp: den svenska skatt som belöper på de utländska inkomsterna (2 kap 10 §), lägst 500 kr och högst hela skatten */
export function limit(swedishTax: number, foreignIncome: number, totalIncome: number): number {
  if (swedishTax <= 0 || foreignIncome <= 0) return 0;
  const prop = totalIncome > 0 ? Math.floor((swedishTax * Math.min(foreignIncome, totalIncome)) / totalIncome) : 0;
  return Math.min(swedishTax, Math.max(MIN_LIMIT, prop));
}

/** Avräkning för ett år: årets skatt först, därefter sparade belopp äldst först (högst fem år gamla) */
export function computeYear(o: { year: number; creditable: number; limit: number; carried: { year: number; amount: number }[] }) {
  const usable = o.carried.filter((c) => c.year >= o.year - CARRY_YEARS && c.year < o.year && c.amount > 0).sort((a, b) => a.year - b.year);
  let room = o.limit;
  const fromThisYear = Math.min(o.creditable, room);
  room -= fromThisYear;
  const used: { year: number; amount: number }[] = [];
  for (const c of usable) { if (room <= 0) break; const u = Math.min(c.amount, room); used.push({ year: c.year, amount: u }); room -= u; }
  const expired = o.carried.filter((c) => c.year < o.year - CARRY_YEARS && c.amount > 0).reduce((s, c) => s + c.amount, 0);
  return { credited: fromThisYear + used.reduce((s, u) => s + u.amount, 0), fromThisYear, used, carry: o.creditable - fromThisYear, expired };
}
