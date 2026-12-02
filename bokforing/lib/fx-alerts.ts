// Valutakurslarm: orealiserad kursvinst eller kursförlust på öppna poster mot bokförd kurs

export interface OpenItem { kind: 'bank' | 'receivable' | 'payable'; currency: string; amountCurrency: number; bookedSek: number }

/** Resultat per valuta: positivt = vinst. Kundfordringar och bank vinner på stigande kurs, leverantörsskulder förlorar. */
export function unrealized(items: OpenItem[], rates: Record<string, number>) {
  const per = new Map<string, { currency: string; open: number; booked: number; valued: number; result: number; rate: number | null }>();
  for (const i of items) {
    if (i.kind === 'bank') continue; // bankkonton omvärderas i bokslutet, larmet gäller fakturor
    const rate = rates[i.currency] ?? null;
    const p = per.get(i.currency) ?? { currency: i.currency, open: 0, booked: 0, valued: 0, result: 0, rate };
    const valued = rate ? Math.round(i.amountCurrency * rate) : i.bookedSek;
    const diff = valued - i.bookedSek;
    p.open += i.kind === 'payable' ? -i.amountCurrency : i.amountCurrency;
    p.booked += i.kind === 'payable' ? -i.bookedSek : i.bookedSek;
    p.valued += i.kind === 'payable' ? -valued : valued;
    p.result += i.kind === 'payable' ? -diff : diff;
    per.set(i.currency, p);
  }
  const rows = [...per.values()].sort((a, b) => a.currency.localeCompare(b.currency));
  return { rows, total: rows.reduce((s, r) => s + r.result, 0) };
}

/** Larm när förlusten (negativt resultat) är större än gränsen */
export const breach = (result: number, limit: number) => result < 0 && -result > limit;
