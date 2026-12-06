// Livsmedelsbutik (ren logik). Belopp i öre.
// Livsmedel har 12 % moms och övriga varor 25 %. Pant ligger utanför momsen: pant som kunderna betalar är en skuld till pantsystemet
// och pant som butiken betalar ut för returnerade burkar och flaskor är en fordran. De nettas vid månadsavräkningen.
// Som spelombud tar butiken emot insatser för ombudsgivarens räkning (skuld) och betalar ut vinster. Provisionen för spel är momsfri;
// provision som paketombud har 25 % moms.
export const ACCOUNTS = { food: 3076, other: 3077, spelCommission: 3078, parcelCommission: 3079, pantDebt: 2883, pantReceivable: 1524, stakesDebt: 2884, vat12: 2621, vat25: 2611 } as const;

export const vatIn = (gross: number, pct: number) => Math.round(gross * pct / (100 + pct));

export function dayLines(o: { food: number; other: number; pantIn: number; pantOut: number; stakes: number; payouts: number; bank: number }) {
  const v12 = vatIn(o.food, 12), v25 = vatIn(o.other, 25);
  const cash = o.food + o.other + o.pantIn - o.pantOut + o.stakes - o.payouts;
  const lines: { account: number; amount: number }[] = [];
  if (cash) lines.push({ account: o.bank, amount: cash });
  if (o.food) lines.push({ account: ACCOUNTS.food, amount: -(o.food - v12) }, { account: ACCOUNTS.vat12, amount: -v12 });
  if (o.other) lines.push({ account: ACCOUNTS.other, amount: -(o.other - v25) }, { account: ACCOUNTS.vat25, amount: -v25 });
  if (o.pantIn) lines.push({ account: ACCOUNTS.pantDebt, amount: -o.pantIn });
  if (o.pantOut) lines.push({ account: ACCOUNTS.pantReceivable, amount: o.pantOut });
  if (o.stakes - o.payouts) lines.push({ account: ACCOUNTS.stakesDebt, amount: -(o.stakes - o.payouts) });
  return { cash, vat: v12 + v25, lines };
}
/** Pantavräkning: skulden för inbetald pant mot fordran för utbetald – nettot betalas till eller från pantsystemet */
export function pantLines(o: { pantIn: number; pantOut: number; bank: number }) {
  const net = o.pantIn - o.pantOut;
  const lines: { account: number; amount: number }[] = [];
  if (o.pantIn) lines.push({ account: ACCOUNTS.pantDebt, amount: o.pantIn });
  if (o.pantOut) lines.push({ account: ACCOUNTS.pantReceivable, amount: -o.pantOut });
  if (net) lines.push({ account: o.bank, amount: -net });
  return { net, lines };
}
/** Ombudsredovisning: insatser minus vinster minus momsfri provision betalas till ombudsgivaren; paketprovision med moms kvittas */
export function agentLines(o: { stakes: number; payouts: number; commission: number; parcel: number; bank: number }) {
  const parcelVat = vatIn(o.parcel, 25);
  const pay = o.stakes - o.payouts - o.commission - o.parcel;
  const lines: { account: number; amount: number }[] = [];
  if (o.stakes - o.payouts) lines.push({ account: ACCOUNTS.stakesDebt, amount: o.stakes - o.payouts });
  if (o.commission) lines.push({ account: ACCOUNTS.spelCommission, amount: -o.commission });
  if (o.parcel) lines.push({ account: ACCOUNTS.parcelCommission, amount: -(o.parcel - parcelVat) }, { account: ACCOUNTS.vat25, amount: -parcelVat });
  if (pay) lines.push({ account: o.bank, amount: -pay });
  return { pay, parcelVat, lines };
}
export const prevMonth = (iso: string) => { const [y, m] = iso.split('-').map(Number); return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`; };
export const monthEnd = (period: string) => { const [y, m] = period.split('-').map(Number); return `${period}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`; };
