// Kompetensmatris: nivå 1 = grundläggande, 2 = självständig, 3 = expert/kan lära ut.
export const LEVEL: Record<number, string> = { 1: 'Grund', 2: 'Självständig', 3: 'Expert' };
export type Holding = { employee: number; competency: number; level: number; validUntil: string | null };
export const valid = (h: Holding, today: string) => !h.validUntil || h.validUntil >= today;

/** Högsta giltiga nivå per anställd och kompetens */
export function levels(holdings: Holding[], today: string) {
  const m = new Map<string, number>();
  for (const h of holdings) if (valid(h, today)) { const k = `${h.employee}:${h.competency}`; m.set(k, Math.max(m.get(k) ?? 0, h.level)); }
  return m;
}
/** Luckor: krav i den anställdas roller som inte uppfylls */
export function gaps(o: { employees: { id: number; roles: number[] }[]; requirements: { role: number; competency: number; min: number }[]; levels: Map<string, number> }) {
  const out: { employee: number; competency: number; need: number; has: number }[] = [];
  for (const e of o.employees) {
    const need = new Map<number, number>();
    for (const r of o.requirements.filter((x) => e.roles.includes(x.role))) need.set(r.competency, Math.max(need.get(r.competency) ?? 0, r.min));
    for (const [c, n] of need) { const has = o.levels.get(`${e.id}:${c}`) ?? 0; if (has < n) out.push({ employee: e.id, competency: c, need: n, has }); }
  }
  return out;
}
/** Ensamberoende: kompetenser som krävs i någon roll men bara en (eller ingen) anställd har på självständig nivå */
export function singles(o: { competencies: number[]; required: Set<number>; levels: Map<string, number>; employees: number[] }) {
  return o.competencies.filter((c) => o.required.has(c)).map((c) => ({ competency: c, holders: o.employees.filter((e) => (o.levels.get(`${e}:${c}`) ?? 0) >= 2) })).filter((x) => x.holders.length <= 1);
}
