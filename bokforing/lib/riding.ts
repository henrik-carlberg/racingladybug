// Ridskola och stall (ren logik). Belopp i öre.
// Ridlektioner är idrottstjänst (6 % moms) och terminsavgiften faktureras i förskott och intäktsförs över terminens månader.
// Inackordering (uppstallning med skötsel) har 25 % moms; tillägg som hovslagare och täckesbyten vidarefaktureras med 25 %.
export const ACCOUNTS = { lessons: 3137, livery: 3138, extras: 3139, deferred: 2476, feed: 4016, vat6: 2631, vat25: 2611, inVat: 2641, receivable: 1510 } as const;
export const LATE_DAYS = 30;

type L = { account: number; amount: number };
const nz = (l: L[]) => l.filter((x) => x.amount !== 0);
const vat6In = (g: number) => Math.round(g * 6 / 106);
const vat25In = (g: number) => Math.round(g * 20 / 100);

export function termLines(gross: number) {
  const vat = vat6In(gross);
  return { vat, net: gross - vat, lines: [{ account: ACCOUNTS.receivable, amount: gross }, { account: ACCOUNTS.deferred, amount: -(gross - vat) }, { account: ACCOUNTS.vat6, amount: -vat }] };
}
export const paidLines = (gross: number, bank: number): L[] => [{ account: bank, amount: gross }, { account: ACCOUNTS.receivable, amount: -gross }];
export const recognizeLines = (amount: number): L[] => [{ account: ACCOUNTS.deferred, amount }, { account: ACCOUNTS.lessons, amount: -amount }];

/** Terminens månader som YYYY-MM från start till slut */
export function termMonths(starts: string, ends: string) {
  const out: string[] = [];
  let y = Number(starts.slice(0, 4)), m = Number(starts.slice(5, 7));
  const ey = Number(ends.slice(0, 4)), em = Number(ends.slice(5, 7));
  while (y < ey || (y === ey && m <= em)) { out.push(`${y}-${String(m).padStart(2, '0')}`); m++; if (m > 12) { m = 1; y++; } if (out.length > 24) break; }
  return out;
}
/** När månaden kan intäktsföras: månadens sista dag, eller terminens slut om den kommer före */
export function monthClose(month: string, ends: string) {
  const [y, m] = month.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  return ends < last ? ends : last;
}
export const share = (remaining: number, monthsLeft: number) => (monthsLeft <= 0 ? 0 : Math.round(remaining / monthsLeft));

export function liveryLines(fee: number, extras: number) {
  const vf = vat25In(fee), ve = vat25In(extras);
  return { gross: fee + extras, vat: vf + ve, lines: nz([{ account: ACCOUNTS.receivable, amount: fee + extras }, { account: ACCOUNTS.livery, amount: -(fee - vf) }, { account: ACCOUNTS.extras, amount: -(extras - ve) }, { account: ACCOUNTS.vat25, amount: -(vf + ve) }]) };
}
export function feedLines(gross: number, rate: number, bank: number) {
  const vat = Math.round(gross * rate / (100 + rate));
  return { vat, lines: nz([{ account: ACCOUNTS.feed, amount: gross - vat }, { account: ACCOUNTS.inVat, amount: vat }, { account: bank, amount: -gross }]) };
}
