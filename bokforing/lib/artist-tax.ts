// A-SINK (lag 1991:591): 15 % särskild inkomstskatt på ersättning till utomlands bosatta artister och idrottare.
// Utbetalaren drar skatten och redovisar den i arbetsgivardeklarationen. Ersättning för nödvändiga resor, kost och logi är skattefri,
// liksom ersättning som är undantagen enligt skatteavtal. Öretal bortfaller. Ren logik, öre.

export const A_SINK_PCT = 15;
export const EMPLOYER_FEE_PCT = 31.42;
export type PayeeKind = 'artist' | 'athlete' | 'group';
export const PAYEE_LABELS: Record<PayeeKind, string> = { artist: 'Artist', athlete: 'Idrottare', group: 'Utländskt artistföretag' };
export const EXPENSE_ACCOUNT = 6550, TAX_DEBT = 2710, FEE_ACCOUNT = 7510, FEE_DEBT = 2731;

/** Skatt och arbetsgivaravgifter för en utbetalning */
export function artistTax(o: { fee: number; kind: PayeeKind; exempt: boolean; hasA1: boolean }): { tax: number; employerFee: number; net: number } {
  const tax = o.exempt ? 0 : Math.floor((o.fee * A_SINK_PCT) / 100 / 100) * 100;
  // Arbetsgivaravgifter för fysiska personer utan intyg om att de omfattas av hemlandets socialförsäkring; inte för artistföretag
  const employerFee = o.kind === 'group' || o.hasA1 ? 0 : Math.round((o.fee * EMPLOYER_FEE_PCT) / 100);
  return { tax, employerFee, net: o.fee - tax };
}

/** Redovisningsperiod (månaden för utbetalningen) och sista dag för arbetsgivardeklarationen */
export function reportDue(period: string): string {
  const [y, m] = period.split('-').map(Number);
  const ny = m === 12 ? y + 1 : y, nm = m === 12 ? 1 : m + 1;
  return `${ny}-${String(nm).padStart(2, '0')}-${nm === 1 || nm === 8 ? '17' : '12'}`;
}
