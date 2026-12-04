// Personaluthyrning (ren logik). Belopp i öre, timmar som decimaltal.
// Uthyrning av personal till byggföretag för byggtjänster omfattas av omvänd skattskyldighet (ML 16 kap 13 §):
// fakturan saknar moms och försäljningen redovisas i ruta 41.
export const VAT_PCT = 25;
export const ACCOUNTS = { receivable: 1510, income: 3041, construction: 3231, vat: 2611 } as const;

/** Intäkt, kostnad och täckningsbidrag för ett uppdrag */
export function margin(o: { rate: number; cost: number; hours: number }) {
  const revenue = Math.round(o.rate * o.hours), cost = Math.round(o.cost * o.hours);
  const contribution = revenue - cost;
  return { revenue, cost, contribution, pct: revenue ? Math.round((contribution / revenue) * 1000) / 10 : 0 };
}

/** Tillgängliga arbetstimmar en månad: vardagar gånger åtta timmar */
export function workHours(month: string) {
  const [y, m] = month.split('-').map(Number);
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  let n = 0;
  for (let d = 1; d <= days; d++) { const wd = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); if (wd !== 0 && wd !== 6) n++; }
  return n * 8;
}

/** Beläggning i procent: fakturerade timmar av tillgängliga */
export const utilization = (hours: number, month: string) => Math.round((hours / workHours(month)) * 1000) / 10;

/** Fakturering av en månads timmar: 25 % moms, eller omvänd skattskyldighet vid uthyrning till byggföretag */
export function invoiceLines(net: number, construction: boolean) {
  const vat = construction ? 0 : Math.round(net * VAT_PCT / 100);
  const lines: { account: number; amount: number }[] = [{ account: ACCOUNTS.receivable, amount: net + vat }, { account: construction ? ACCOUNTS.construction : ACCOUNTS.income, amount: -net }];
  if (vat) lines.push({ account: ACCOUNTS.vat, amount: -vat });
  return { lines, net, vat };
}

export const activeIn = (a: { startOn: string; endOn: string | null }, month: string) => a.startOn.slice(0, 7) <= month && (!a.endOn || a.endOn.slice(0, 7) >= month);
