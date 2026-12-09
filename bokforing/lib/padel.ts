// Padelhall. Banhyra och kurser är rätt att utöva idrott (6 % moms). Butiken säljer med 25 % och kaféet med 12 %.
// Medlemskap betalas i förskott och intäktsförs månadsvis (2844); klippkort intäktsförs per klipp (2845). Ren logik, öre.
export const ACCOUNTS = { court: 3267, course: 3268, shop: 3269, cafe: 3270, members: 2844, cards: 2845, vat6: 2631, vat12: 2621, vat25: 2611 } as const;
type L = { account: number; amount: number };
const nz = (l: L[]) => l.filter((x) => x.amount !== 0);
export const vat6In = (g: number) => Math.round(g * 6 / 106);
export const vat12In = (g: number) => Math.round(g * 12 / 112);
export const vat25In = (g: number) => Math.round(g * 20 / 100);

export function bookingLines(gross: number, bank: number) {
  const vat = vat6In(gross);
  return { vat, net: gross - vat, lines: nz([{ account: bank, amount: gross }, { account: ACCOUNTS.court, amount: -(gross - vat) }, { account: ACCOUNTS.vat6, amount: -vat }]) };
}
/** Dagskassa: kurser 6 %, butik 25 %, kafé 12 % – inklusive moms */
export function dayLines({ course, shop, cafe, bank }: { course: number; shop: number; cafe: number; bank: number }) {
  const c = vat6In(course), s = vat25In(shop), f = vat12In(cafe);
  return { vat: c + s + f, lines: nz([{ account: bank, amount: course + shop + cafe }, { account: ACCOUNTS.course, amount: -(course - c) }, { account: ACCOUNTS.shop, amount: -(shop - s) },
    { account: ACCOUNTS.cafe, amount: -(cafe - f) }, { account: ACCOUNTS.vat6, amount: -c }, { account: ACCOUNTS.vat25, amount: -s }, { account: ACCOUNTS.vat12, amount: -f }]) };
}
/** Medlemskap eller klippkort i förskott (6 %): moms nu, nettot som skuld */
export function prepaidLines(gross: number, bank: number, deferred: number) {
  const vat = vat6In(gross);
  return { vat, net: gross - vat, lines: nz([{ account: bank, amount: gross }, { account: deferred, amount: -(gross - vat) }, { account: ACCOUNTS.vat6, amount: -vat }]) };
}
export const recognizeLines = (amount: number, deferred: number): L[] => nz([{ account: deferred, amount }, { account: ACCOUNTS.court, amount: -amount }]);
/** Medlemskapets intäkt t.o.m. månaden: lika mycket per månad från startmånaden */
export function earnedThrough(net: number, startMonth: string, months: number, month: string) {
  const [sy, sm] = startMonth.split('-').map(Number), [y, m] = month.split('-').map(Number);
  const n = Math.min(months, Math.max(0, (y - sy) * 12 + (m - sm) + 1));
  return n >= months ? net : Math.round(net * n / months);
}
/** Klippets värde; sista klippet tar resten */
export const clipValue = (net: number, clips: number, used: number) => (used >= clips - 1 ? net - Math.round(net / clips) * (clips - 1) : Math.round(net / clips));
/** Beläggning i procent: bokade timmar mot öppna timmar för månadens dagar */
export function utilisation(booked: number, hoursPerWeek: number, days: number) {
  const open = hoursPerWeek * days / 7; return open > 0 ? Math.round(booked * 1000 / open) / 10 : 0;
}
export function parseSlot(s: string): string | null { const m = /^([01]\d|2[0-3])[:.]?([0-5]\d)$/.exec(String(s).trim()); return m ? `${m[1]}:${m[2]}` : null; }
export const daysInMonth = (month: string) => { const [y, m] = month.split('-').map(Number); return new Date(Date.UTC(y, m, 0)).getUTCDate(); };
