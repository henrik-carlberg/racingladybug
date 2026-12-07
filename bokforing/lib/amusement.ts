// Nöjespark och lekland (ren logik). Belopp i öre.
// Entré till nöjespark och lekland har 6 % moms, mat 12 % och varor 25 %. Ett kalaspaket fördelas på entré, mat och kalaspåse efter delarnas listpriser.
// Årskort intäktsförs jämnt över tolv månader från köpmånaden.
export const ACCOUNTS = { admission: 3165, food: 3166, merch: 3167, deferred: 2483, vat6: 2631, vat12: 2621, vat25: 2611 } as const;
export const CARD_MONTHS = 12;

type L = { account: number; amount: number };
const nz = (l: L[]) => l.filter((x) => x.amount !== 0);
export const vat6In = (g: number) => Math.round(g * 6 / 106);
export const vat12In = (g: number) => Math.round(g * 12 / 112);
export const vat25In = (g: number) => Math.round(g * 20 / 100);

export function salesLines({ admission, food, merch, bank }: { admission: number; food: number; merch: number; bank: number }) {
  const a = vat6In(admission), f = vat12In(food), m = vat25In(merch);
  return { lines: nz([{ account: bank, amount: admission + food + merch }, { account: ACCOUNTS.admission, amount: -(admission - a) }, { account: ACCOUNTS.food, amount: -(food - f) }, { account: ACCOUNTS.merch, amount: -(merch - m) },
    { account: ACCOUNTS.vat6, amount: -a }, { account: ACCOUNTS.vat12, amount: -f }, { account: ACCOUNTS.vat25, amount: -m }]) };
}
/** Fördela kalaspaketets bruttopris på entré, mat och kalaspåse efter listpriserna (inkl. moms) */
export function partySplit(gross: number, admissionNet: number, foodNet: number, bagNet: number) {
  const wa = admissionNet * 106, wf = foodNet * 112, wb = bagNet * 125, w = wa + wf + wb;
  if (w === 0) return { admission: gross, food: 0, merch: 0 };
  const admission = Math.round(gross * wa / w), food = Math.round(gross * wf / w);
  return { admission, food, merch: gross - admission - food };
}
export function cardLines(gross: number, bank: number) {
  const vat = vat6In(gross);
  return { vat, net: gross - vat, lines: [{ account: bank, amount: gross }, { account: ACCOUNTS.deferred, amount: -(gross - vat) }, { account: ACCOUNTS.vat6, amount: -vat }] as L[] };
}
/** Månadens andel av ett årskort; sista månaden tar resten */
export const cardShare = (net: number, done: number, monthsDone: number) => (monthsDone >= CARD_MONTHS - 1 ? net - done : Math.round(net / CARD_MONTHS));
export const recognizeLines = (amount: number): L[] => [{ account: ACCOUNTS.deferred, amount }, { account: ACCOUNTS.admission, amount: -amount }];
/** Månader från startmånaden till och med månaden (0 om månaden är före) */
export const monthIndex = (start: string, month: string) => { const [sy, sm] = start.split('-').map(Number), [y, m] = month.split('-').map(Number); return (y - sy) * 12 + (m - sm); };
