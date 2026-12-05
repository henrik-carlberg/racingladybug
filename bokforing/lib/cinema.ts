// Biograf och teater (ren logik). Belopp i öre.
// Biljetter till biograf, teater och konsert har 6 % moms. I kiosken har livsmedel (godis, popcorn, läsk) 12 % och övriga varor 25 %.
// Filmhyran till distributören är en procent av biljettintäkterna exkl. moms, dock lägst en minimigaranti per vecka.
// Upplåtelse av film omfattas inte av 6 % för upphovsrätt, så distributören debiterar 25 % moms.
export const ACCOUNTS = { tickets: 3064, kiosk12: 3065, kiosk25: 3066, vat6: 2631, vat12: 2621, vat25: 2611, rental: 4094, inVat: 2641, payable: 2440 } as const;

export const vatIn = (gross: number, pct: number) => Math.round(gross * pct / (100 + pct));

export function screeningLines(o: { tickets: number; kiosk12: number; kiosk25: number; bank: number }) {
  const v6 = vatIn(o.tickets, 6), v12 = vatIn(o.kiosk12, 12), v25 = vatIn(o.kiosk25, 25);
  const total = o.tickets + o.kiosk12 + o.kiosk25;
  const lines: { account: number; amount: number }[] = [{ account: o.bank, amount: total }];
  if (o.tickets) lines.push({ account: ACCOUNTS.tickets, amount: -(o.tickets - v6) }, { account: ACCOUNTS.vat6, amount: -v6 });
  if (o.kiosk12) lines.push({ account: ACCOUNTS.kiosk12, amount: -(o.kiosk12 - v12) }, { account: ACCOUNTS.vat12, amount: -v12 });
  if (o.kiosk25) lines.push({ account: ACCOUNTS.kiosk25, amount: -(o.kiosk25 - v25) }, { account: ACCOUNTS.vat25, amount: -v25 });
  return { ticketNet: o.tickets - v6, total, vat: v6 + v12 + v25, lines };
}

/** Filmhyra för en vecka: procent av biljettintäkt exkl. moms, lägst minimigarantin om filmen visats */
export function rental(o: { ticketNet: number; pct: number; minGuarantee: number; screenings: number }) {
  if (!o.screenings) return 0;
  return Math.max(Math.round(o.ticketNet * o.pct / 100), o.minGuarantee);
}
export function rentalLines(amount: number) {
  const vat = Math.round(amount * 25 / 100);
  return { vat, lines: [{ account: ACCOUNTS.rental, amount }, { account: ACCOUNTS.inVat, amount: vat }, { account: ACCOUNTS.payable, amount: -(amount + vat) }] };
}
/** Måndagen i datumets vecka */
export function weekStart(iso: string) {
  const d = new Date(`${iso}T00:00:00Z`);
  const dow = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - dow);
  return d.toISOString().slice(0, 10);
}
export const weekEnd = (monday: string) => { const d = new Date(`${monday}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + 6); return d.toISOString().slice(0, 10); };
