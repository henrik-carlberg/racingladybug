// Besparingsprogram: möjliga besparingar ur bokföringen och uppföljning av åtgärder. Belopp i öre (kostnader positiva).
export const FEE_ACCOUNTS: Record<number, string> = { 6570: 'Bankkostnader', 8422: 'Dröjsmålsräntor på leverantörsskulder', 8423: 'Kostnadsränta på skatter och avgifter', 6992: 'Övriga ej avdragsgilla kostnader (förseningsavgifter, påminnelser)' };
export type Idea = { key: string; kind: 'growth' | 'fee' | 'seats' | 'duplicate'; title: string; detail: string; account: number | null; yearly: number; potential: number };

export function growthIdeas(rows: { account: number; name: string; now: number; prev: number }[], minPct = 20, minAmount = 500000): Idea[] {
  return rows.filter((r) => r.account >= 4000 && r.account <= 7999 && !(r.account >= 7000 && r.account <= 7699) && r.prev > 0 && r.now - r.prev >= minAmount && (r.now - r.prev) / r.prev * 100 >= minPct)
    .map((r) => ({ key: `g${r.account}`, kind: 'growth' as const, title: `${r.account} ${r.name} har ökat ${Math.round((r.now - r.prev) / r.prev * 100)} %`, detail: 'Jämfört med tolv månader tidigare – se över leverantör, avtal och användning', account: r.account, yearly: r.now, potential: r.now - r.prev }))
    .sort((a, b) => b.potential - a.potential);
}
export function feeIdeas(rows: { account: number; now: number }[]): Idea[] {
  return rows.filter((r) => FEE_ACCOUNTS[r.account] && r.now > 0).map((r) => ({ key: `f${r.account}`, kind: 'fee' as const, title: `${FEE_ACCOUNTS[r.account]}: ${r.account}`, detail: 'Avgifter och räntor som går att undvika med betalning i tid eller ett annat bankupplägg', account: r.account, yearly: r.now, potential: r.now }));
}
export function seatIdeas(subs: { id: number; name: string; account: number; yearly: number; seats: number; used: number }[]): Idea[] {
  return subs.filter((s) => s.seats > s.used).map((s) => ({ key: `s${s.id}`, kind: 'seats' as const, title: `${s.name}: ${s.seats - s.used} av ${s.seats} licenser används inte`, detail: 'Säg upp licenserna inför förnyelsen', account: s.account, yearly: s.yearly, potential: Math.round(s.yearly * (s.seats - s.used) / s.seats) }));
}
export function duplicateIdeas(subs: { id: number; name: string; account: number; yearly: number; category: string }[]): Idea[] {
  const by = new Map<string, typeof subs>();
  for (const s of subs) if (s.category) by.set(s.category, [...(by.get(s.category) ?? []), s]);
  return [...by].filter(([, l]) => l.length > 1).map(([cat, l]) => {
    const sorted = [...l].sort((a, b) => b.yearly - a.yearly);
    return { key: `d${cat}`, kind: 'duplicate' as const, title: `${l.length} abonnemang i samma kategori: ${l.map((x) => x.name).join(', ')}`, detail: `Kategori ${cat} – kan de samordnas?`, account: sorted[0].account, yearly: l.reduce((t, x) => t + x.yearly, 0), potential: sorted.slice(1).reduce((t, x) => t + x.yearly, 0) };
  });
}
/** Faktisk besparing: utgångsläget minus kostnaden sedan start uppräknad till helår */
export function realised(baseline: number, costSince: number, monthsSince: number) {
  if (monthsSince <= 0) return null;
  return Math.round(baseline - costSince * 12 / monthsSince);
}
