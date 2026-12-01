// Kundkoncentration: andelar, HHI-index och vad som händer om en kund försvinner. Belopp i öre.
export const HHI_HIGH = 2500, TOP_SHARE_HIGH = 25;
export function shares(rows: { id: number; revenue: number }[]) {
  const pos = rows.filter((r) => r.revenue > 0).sort((a, b) => b.revenue - a.revenue);
  const total = pos.reduce((s, r) => s + r.revenue, 0);
  let cum = 0;
  return { total, rows: pos.map((r) => { const share = total ? r.revenue / total * 100 : 0; cum += share; return { ...r, share: Math.round(share * 10) / 10, cumulative: Math.round(cum * 10) / 10 }; }) };
}
/** Herfindahl–Hirschman-index på andelar i procent (0–10 000) */
export const hhi = (sharesPct: number[]) => Math.round(sharesPct.reduce((s, x) => s + x * x, 0));
export function level(index: number, top: number) {
  if (index >= HHI_HIGH || top >= TOP_SHARE_HIGH) return 'high' as const;
  if (index >= 1500 || top >= 15) return 'medium' as const;
  return 'low' as const;
}
/** Bortfall av en kund: täckningsbidraget som försvinner och månatlig inbetalning som uteblir */
export function lossScenario(o: { revenue: number; marginPct: number; vatPct: number; result: number; receivable: number }) {
  const contribution = Math.round(o.revenue * o.marginPct / 100);
  return { contribution, resultAfter: o.result - contribution, monthlyCash: Math.round(o.revenue * (1 + o.vatPct / 100) / 12), receivable: o.receivable };
}
