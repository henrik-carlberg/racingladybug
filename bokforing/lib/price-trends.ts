// Prisutveckling per leverantör och kostnadskonto: snittbelopp per faktura senaste året mot året före, jämfört med inflationen

export interface CostLine { supplier: number; account: number; date: string; amount: number }

export function priceTrends(lines: CostLine[], today: string, inflationPct: number) {
  const t = Date.parse(today + 'T12:00:00Z');
  const cut1 = new Date(t - 365 * 864e5).toISOString().slice(0, 10), cut2 = new Date(t - 730 * 864e5).toISOString().slice(0, 10);
  const groups = new Map<string, { supplier: number; account: number; now: number[]; prev: number[] }>();
  for (const l of lines) {
    if (l.amount <= 0 || l.date > today || l.date <= cut2) continue;
    const k = `${l.supplier}:${l.account}`;
    const g = groups.get(k) ?? { supplier: l.supplier, account: l.account, now: [], prev: [] };
    (l.date > cut1 ? g.now : g.prev).push(l.amount); groups.set(k, g);
  }
  const mean = (a: number[]) => a.reduce((s, x) => s + x, 0) / a.length;
  const rows = [...groups.values()].filter((g) => g.now.length >= 2 && g.prev.length >= 2).map((g) => {
    const before = mean(g.prev), after = mean(g.now);
    const change = Math.round((after / before - 1) * 1000) / 10;
    const extra = Math.max(0, Math.round((after - before * (1 + inflationPct / 100)) * g.now.length));
    return { supplier: g.supplier, account: g.account, before: Math.round(before), after: Math.round(after), invoices: g.now.length, change, aboveInflation: change > inflationPct, extra };
  });
  return rows.sort((a, b) => b.extra - a.extra || b.change - a.change);
}
