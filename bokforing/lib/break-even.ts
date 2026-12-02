// Nollpunktsanalys: täckningsgrad, nollpunktsomsättning och säkerhetsmarginal, med "tänk om"-beräkning

export const isVariableByDefault = (account: number) => account >= 4000 && account <= 4999;

export function breakEven(o: { sales: number; variable: number; fixed: number }) {
  const cm = o.sales - o.variable;
  const ratio = o.sales > 0 ? cm / o.sales : 0;
  const point = ratio > 0 ? Math.round(o.fixed / ratio) : null;
  const margin = point == null ? null : o.sales - point;
  return { sales: o.sales, variable: o.variable, fixed: o.fixed, contribution: cm, ratio: Math.round(ratio * 1000) / 10, breakEven: point, breakEvenMonth: point == null ? null : Math.round(point / 12),
    safety: margin, safetyPct: point == null || o.sales <= 0 ? null : Math.round((margin! / o.sales) * 1000) / 10, result: cm - o.fixed };
}

/** Tänk om: pris och volym i procent och förändrade fasta kostnader (kronor per år i öre) */
export function whatIf(base: { sales: number; variable: number; fixed: number }, w: { pricePct: number; volumePct: number; fixedChange: number }) {
  const v = 1 + w.volumePct / 100, p = 1 + w.pricePct / 100;
  return breakEven({ sales: Math.round(base.sales * p * v), variable: Math.round(base.variable * v), fixed: base.fixed + w.fixedChange });
}
