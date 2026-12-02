// Friskvårdsbidrag: skattefritt upp till Skatteverkets gräns (5 000 kr per år) – över gränsen blir hela bidraget en skattepliktig förmån.
// Bolagets eget tak kan vara lägre; att gå över det är ett avsteg från policyn men inte skattepliktigt.
export const WELLNESS_MAX = 500000;
export const WELLNESS_PATTERN = /friskv|gym|massage|simhall|yoga|träningskort|padel|golf|gruppträning/i;

export function wellnessStatus(total: number, limit: number) {
  const cap = Math.min(limit, WELLNESS_MAX);
  const state: 'ok' | 'near' | 'policy' | 'over' = total > WELLNESS_MAX ? 'over' : total > cap ? 'policy' : total >= cap * 0.8 ? 'near' : 'ok';
  return { cap, state, remaining: Math.max(0, cap - total), benefit: state === 'over' ? total : 0 };
}
