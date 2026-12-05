// Trafikskola (ren logik). Belopp i öre.
// Körlektioner är momspliktiga med 25 % (trafikskoleutbildning omfattas inte av undantaget för utbildning).
// Ett lektionspaket som betalas i förskott ger momsplikt direkt vid betalningen; nettot är en skuld till eleven
// som intäktsförs lektion för lektion. Oanvända lektioner kan betalas tillbaka – då krediteras även momsen.
export const ACCOUNTS = { advance: 2422, sales: 3001, outVat: 2611 } as const;
export const STALE_DAYS = 180;

export const vatOf = (price: number) => Math.round(price * 20 / 100);
/** Andel av ett belopp som hör till de n första lektionerna (avrundat så att summan alltid stämmer) */
export const share = (total: number, lessons: number, n: number) => Math.round(total * n / lessons);
/** Belopp för lektionerna consumed+1 … consumed+count */
export const slice = (total: number, lessons: number, consumed: number, count: number) => share(total, lessons, consumed + count) - share(total, lessons, consumed);

export function saleLines(price: number, bank: number) {
  const vat = vatOf(price), net = price - vat;
  return { vat, net, lines: [{ account: bank, amount: price }, { account: ACCOUNTS.outVat, amount: -vat }, { account: ACCOUNTS.advance, amount: -net }] };
}

export const useLines = (amount: number) => [{ account: ACCOUNTS.advance, amount }, { account: ACCOUNTS.sales, amount: -amount }];

export function refundLines(o: { net: number; vat: number; lessons: number; consumed: number; count: number; bank: number }) {
  const net = slice(o.net, o.lessons, o.consumed, o.count), vat = slice(o.vat, o.lessons, o.consumed, o.count);
  const lines: { account: number; amount: number }[] = [{ account: ACCOUNTS.advance, amount: net }];
  if (vat) lines.push({ account: ACCOUNTS.outVat, amount: vat });
  lines.push({ account: o.bank, amount: -(net + vat) });
  return { net, vat, total: net + vat, lines };
}

/** Skuld till eleven inkl. moms för lektioner som varken körts eller återbetalats */
export const remainingValue = (o: { price: number; lessons: number; consumed: number }) => o.price - share(o.price, o.lessons, o.consumed);
