// Apotek (ren logik). Belopp i öre.
// Receptbelagda läkemedel som lämnas ut mot recept är undantagna från moms men med rätt till avdrag för ingående moms.
// Inom högkostnadsskyddet betalar kunden sin egenavgift och regionen resten – regionens del är en fordran tills den betalas.
// Receptfria läkemedel och handelsvaror har 25 % moms.
export const ACCOUNTS = { rx: 3004, otc: 3051, goods: 3052, outVat: 2611, region: 1518 } as const;

export function dayLines(o: { rxPatient: number; rxRegion: number; otc: number; goods: number; bank: number }) {
  const otcVat = Math.round(o.otc * 20 / 100), goodsVat = Math.round(o.goods * 20 / 100);
  const cash = o.rxPatient + o.otc + o.goods;
  const lines: { account: number; amount: number }[] = [];
  if (cash) lines.push({ account: o.bank, amount: cash });
  if (o.rxRegion) lines.push({ account: ACCOUNTS.region, amount: o.rxRegion });
  if (o.rxPatient + o.rxRegion) lines.push({ account: ACCOUNTS.rx, amount: -(o.rxPatient + o.rxRegion) });
  if (o.otc) lines.push({ account: ACCOUNTS.otc, amount: -(o.otc - otcVat) });
  if (o.goods) lines.push({ account: ACCOUNTS.goods, amount: -(o.goods - goodsVat) });
  if (otcVat + goodsVat) lines.push({ account: ACCOUNTS.outVat, amount: -(otcVat + goodsVat) });
  return { vat: otcVat + goodsVat, net: { rx: o.rxPatient + o.rxRegion, otc: o.otc - otcVat, goods: o.goods - goodsVat }, lines };
}

/** Bruttomarginal: försäljning utan moms minus inköpsvärde */
export const margin = (revenue: number, cost: number) => ({ margin: revenue - cost, pct: revenue ? Math.round((revenue - cost) / revenue * 1000) / 10 : 0 });
export const settleLines = (amount: number, bank: number) => [{ account: bank, amount }, { account: ACCOUNTS.region, amount: -amount }];
