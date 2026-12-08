// Bokhandel och förlag (ren logik). Belopp i öre.
// Böcker, även e-böcker och ljudböcker, har 6 % moms. Övriga varor i butiken har 25 %.
// Förlaget säljer till bokhandlar med returrätt. Intäkten minskas direkt med en reserv för förväntade returer (procent av fakturan).
// Returer krediteras med moms och tas från reserven; överstiger de reserven belastar resten intäkten. Reserv som inte behövts
// när returfristen gått ut löses upp vid den kvartalsvisa avstämningen.
export const ACCOUNTS = { books: 3070, other: 3071, trade: 3072, returns: 3073, reserveCost: 3798, reserve: 2991, vat6: 2631, vat25: 2611, receivable: 1510 } as const;
export const RETURN_DAYS = 180;

export const vatIn = (gross: number, pct: number) => Math.round(gross * pct / (100 + pct));

export function storeDayLines(o: { books: number; other: number; bank: number }) {
  const v6 = vatIn(o.books, 6), v25 = vatIn(o.other, 25);
  const lines: { account: number; amount: number }[] = [{ account: o.bank, amount: o.books + o.other }];
  if (o.books) lines.push({ account: ACCOUNTS.books, amount: -(o.books - v6) }, { account: ACCOUNTS.vat6, amount: -v6 });
  if (o.other) lines.push({ account: ACCOUNTS.other, amount: -(o.other - v25) }, { account: ACCOUNTS.vat25, amount: -v25 });
  return { vat: v6 + v25, lines };
}
/** Faktura till bokhandel: 6 % moms på nettot och reserv för returer */
export function tradeLines(o: { net: number; returnPct: number }) {
  const vat = Math.round(o.net * 6 / 100), reserve = Math.round(o.net * o.returnPct / 100);
  const lines: { account: number; amount: number }[] = [{ account: ACCOUNTS.receivable, amount: o.net + vat }, { account: ACCOUNTS.trade, amount: -o.net }, { account: ACCOUNTS.vat6, amount: -vat }];
  if (reserve) lines.push({ account: ACCOUNTS.reserveCost, amount: reserve }, { account: ACCOUNTS.reserve, amount: -reserve });
  return { vat, reserve, lines };
}
/** Retur: kreditering med moms, i första hand mot reserven */
export function returnLines(o: { net: number; reserveLeft: number }) {
  const vat = Math.round(o.net * 6 / 100), fromReserve = Math.min(o.net, o.reserveLeft), excess = o.net - fromReserve;
  const lines: { account: number; amount: number }[] = [];
  if (fromReserve) lines.push({ account: ACCOUNTS.reserve, amount: fromReserve });
  if (excess) lines.push({ account: ACCOUNTS.returns, amount: excess });
  lines.push({ account: ACCOUNTS.vat6, amount: vat }, { account: ACCOUNTS.receivable, amount: -(o.net + vat) });
  return { vat, fromReserve, excess, lines };
}
export const releaseLines = (amount: number) => [{ account: ACCOUNTS.reserve, amount }, { account: ACCOUNTS.reserveCost, amount: -amount }];
export const reserveLeft = (o: { reserve: number; returned: number; released: number }) => Math.max(0, o.reserve - o.returned - o.released);
export const quarterOf = (iso: string) => `${iso.slice(0, 4)}-Q${Math.floor((Number(iso.slice(5, 7)) - 1) / 3) + 1}`;
export const prevQuarter = (iso: string) => { const y = Number(iso.slice(0, 4)), q = Math.floor((Number(iso.slice(5, 7)) - 1) / 3) + 1; return q === 1 ? `${y - 1}-Q4` : `${y}-Q${q - 1}`; };
export const quarterEnd = (q: string) => { const y = Number(q.slice(0, 4)), n = Number(q.slice(6)); const m = n * 3; return `${y}-${String(m).padStart(2, '0')}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`; };
