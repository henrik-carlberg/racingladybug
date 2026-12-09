// Bensinstation och biltvätt. Drivmedlet säljs i kommission för oljebolaget: kassan för drivmedel är oljebolagets pengar (skuld 2835)
// och stationens intäkt är provisionen, som avräknas per månad med 25 % moms. Butiken säljer mat (12 %) och övriga varor (25 %),
// biltvätten 25 %. Tvättkort betalas i förskott, momsen redovisas vid köpet och nettot intäktsförs per tvätt. Ren logik, öre.
export const ACCOUNTS = { food: 3246, goods: 3247, wash: 3248, commission: 3249, washDeferred: 2834, oil: 2835, vat12: 2621, vat25: 2611, inVat: 2641 } as const;
type L = { account: number; amount: number };
const nz = (l: L[]) => l.filter((x) => x.amount !== 0);
export const vat12In = (g: number) => Math.round(g * 12 / 112);
export const vat25In = (g: number) => Math.round(g * 20 / 100);

/** Dagskassa: drivmedel (oljebolagets), butik mat och övrigt, biltvätt – allt inklusive moms */
export function dayLines({ fuel, food, goods, wash, bank }: { fuel: number; food: number; goods: number; wash: number; bank: number }) {
  const f = vat12In(food), g = vat25In(goods), w = vat25In(wash);
  return { vat: f + g + w, lines: nz([{ account: bank, amount: fuel + food + goods + wash }, { account: ACCOUNTS.oil, amount: -fuel }, { account: ACCOUNTS.food, amount: -(food - f) },
    { account: ACCOUNTS.goods, amount: -(goods - g) }, { account: ACCOUNTS.wash, amount: -(wash - w) }, { account: ACCOUNTS.vat12, amount: -f }, { account: ACCOUNTS.vat25, amount: -(g + w) }]) };
}
/** Avräkning med oljebolaget: drivmedelskassan betalas ut med avdrag för provisionen inklusive moms */
export function settleLines(fuel: number, commission: number, bank: number) {
  const vat = Math.round(commission * 25 / 100), payout = fuel - commission - vat;
  if (payout < 0) throw new Error('Provisionen är större än drivmedelskassan');
  return { vat, payout, lines: nz([{ account: ACCOUNTS.oil, amount: fuel }, { account: ACCOUNTS.commission, amount: -commission }, { account: ACCOUNTS.vat25, amount: -vat }, { account: bank, amount: -payout }]) };
}
export function cardLines(gross: number, bank: number) {
  const vat = vat25In(gross);
  return { vat, net: gross - vat, lines: nz([{ account: bank, amount: gross }, { account: ACCOUNTS.washDeferred, amount: -(gross - vat) }, { account: ACCOUNTS.vat25, amount: -vat }]) };
}
/** Värdet av en tvätt; sista tvätten tar resten */
export const washValue = (net: number, washes: number, used: number) => (used >= washes - 1 ? net - Math.round(net / washes) * (washes - 1) : Math.round(net / washes));
export const recognizeLines = (amount: number): L[] => nz([{ account: ACCOUNTS.washDeferred, amount }, { account: ACCOUNTS.wash, amount: -amount }]);
export function parseLiters(s: string): number | null {
  const v = Number(String(s).replace(/\s/g, '').replace(',', '.'));
  return Number.isFinite(v) && v >= 0 && v < 1e9 ? Math.round(v * 10) / 10 : null;
}
/** Mätarskillnad i liter mellan pumpmätarens uppmätta och kassans rapporterade liter (positiv = mer ut ur pumpen än betalt) */
export const meterGap = (metered: number, reported: number) => Math.round((metered - reported) * 10) / 10;
export const prevMonth = (iso: string) => { const [y, m] = iso.split('-').map(Number); return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`; };
