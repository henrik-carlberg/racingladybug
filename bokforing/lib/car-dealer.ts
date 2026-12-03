// Bilhandel (ren logik). Belopp i öre.
// VMB-bil: köpt utan moms (från privatperson eller med VMB). Vid försäljning är momsen 20 % av marginalen (25/125),
// marginalen = försäljningspris − inköpspris, beskattningsunderlaget (marginalen utan moms) redovisas i ruta 07. Negativ marginal ger ingen moms.
// Momsbil: köpt med avdragsgill moms, säljs med 25 % moms på hela priset. Reparationer har alltid avdragsgill moms men ingår inte i VMB-marginalen.
export type Scheme = 'vmb' | 'vat';
export const SCHEME_LABELS: Record<Scheme, string> = { vmb: 'VMB-bil', vat: 'Momsbil' };
export const ACCOUNTS = { stockVmb: 1461, stockVat: 1462, cogs: 4010, repairs: 4019, vmbBase: 3213, vmbOther: 3214, sales: 3001, outVat: 2611, inVat: 2641 } as const;
export const LONG_STOCK_DAYS = 90;

export const stockAccount = (s: Scheme) => (s === 'vmb' ? ACCOUNTS.stockVmb : ACCOUNTS.stockVat);

export function purchaseLines(o: { scheme: Scheme; purchase: number; purchaseVat: number; bank: number }) {
  const vat = o.scheme === 'vat' ? o.purchaseVat : 0;
  return [{ account: stockAccount(o.scheme), amount: o.purchase }, ...(vat ? [{ account: ACCOUNTS.inVat, amount: vat }] : []), { account: o.bank, amount: -(o.purchase + vat) }];
}

/** Moms vid försäljning. price inklusive moms. */
export function saleVat(o: { scheme: Scheme; price: number; purchase: number }) {
  if (o.scheme === 'vat') return { vat: Math.round(o.price * 20 / 100), margin: null, base: null };
  const margin = o.price - o.purchase;
  if (margin <= 0) return { vat: 0, margin, base: 0 };
  const vat = Math.round(margin * 20 / 100);
  return { vat, margin, base: margin - vat };
}

export function saleLines(o: { scheme: Scheme; price: number; purchase: number; bank: number }) {
  const s = saleVat(o);
  const lines: { account: number; amount: number }[] = [{ account: o.bank, amount: o.price }];
  if (o.scheme === 'vat') lines.push({ account: ACCOUNTS.sales, amount: -(o.price - s.vat) });
  else {
    if (s.base) lines.push({ account: ACCOUNTS.vmbBase, amount: -s.base });
    lines.push({ account: ACCOUNTS.vmbOther, amount: -(o.price - s.vat - (s.base ?? 0)) });
  }
  if (s.vat) lines.push({ account: ACCOUNTS.outVat, amount: -s.vat });
  lines.push({ account: ACCOUNTS.cogs, amount: o.purchase }, { account: stockAccount(o.scheme), amount: -o.purchase });
  return { lines, ...s };
}

/** Resultat per bil: försäljning utan moms − inköp − kostnader utan moms */
export const profit = (o: { price: number; saleVat: number; purchase: number; costs: number }) => o.price - o.saleVat - o.purchase - o.costs;

export const daysInStock = (boughtOn: string, until: string) => Math.round((Date.parse(until) - Date.parse(boughtOn)) / 864e5);
