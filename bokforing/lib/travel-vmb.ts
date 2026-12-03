// Vinstmarginalbeskattning av resetjänster (ren logik). Belopp i öre.
// Marginalen = resans pris minus köpta resetjänster, båda inklusive moms. Momsen är 20 % av en positiv marginal (25/125).
// Den del av marginalen som avser resetjänster utanför EU är undantagen från moms (fördelas efter kostnaderna).
export const ACCOUNTS = { receivable: 1510, vat: 2611, base: 3213, other: 3215 } as const;

export function settleTrip(o: { price: number; costs: { amount: number; outsideEu: boolean }[] }) {
  const costs = o.costs.reduce((s, c) => s + c.amount, 0);
  const outside = o.costs.filter((c) => c.outsideEu).reduce((s, c) => s + c.amount, 0);
  const margin = o.price - costs;
  if (margin <= 0) return { costs, margin, outsidePct: 0, exempt: 0, taxable: 0, vat: 0, base: 0, other: o.price };
  const share = costs > 0 ? outside / costs : 0;
  const exempt = Math.round(margin * share);
  const taxable = margin - exempt;
  const vat = Math.round(taxable * 0.2);
  const base = taxable - vat;
  return { costs, margin, outsidePct: Math.round(share * 1000) / 10, exempt, taxable, vat, base, other: o.price - vat - base };
}

/** Bokföring vid försäljningen: kundfordran mot moms (ruta 10), beskattningsunderlag (ruta 07) och resten (kostnadsdel och undantagen marginal) */
export function tripLines(s: { vat: number; base: number; other: number }, price: number) {
  return [
    { account: ACCOUNTS.receivable, amount: price },
    ...(s.vat ? [{ account: ACCOUNTS.vat, amount: -s.vat }] : []),
    ...(s.base ? [{ account: ACCOUNTS.base, amount: -s.base }] : []),
    ...(s.other ? [{ account: ACCOUNTS.other, amount: -s.other }] : []),
  ];
}
