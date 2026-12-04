// Friskola och förskola (ren logik). Belopp i öre.
// Utbildning och barnomsorg är undantagna från moms. Kommunen betalar bidrag (skolpeng) per inskrivet barn eller elev och månad,
// och lämnar dessutom ersättning för ingående moms med 6 % av bidraget, eftersom enskilda huvudmän inte kan dra av momsen.
export type Form = 'preschool' | 'school' | 'leisure';
export const FORM_LABELS: Record<Form, string> = { preschool: 'Förskola', school: 'Grundskola', leisure: 'Fritidshem' };
export const ACCOUNTS = { revenue: 3004, compensation: 3986 } as const;
export const COMP_PCT = 6;

export const compensation = (amount: number) => Math.round(amount * COMP_PCT / 100);
/** Förväntat bidrag enligt elevantal och belopp per elev */
export const expected = (pupils: number, rate: number) => pupils * rate;
/** Avvikelse mellan utbetalt och förväntat bidrag (positiv = mer än förväntat) */
export const deviation = (o: { pupils: number; rate: number; amount: number }) => o.amount - expected(o.pupils, o.rate);

export function lines(o: { amount: number; compensation: number; bank: number }) {
  const l: { account: number; amount: number }[] = [{ account: o.bank, amount: o.amount + o.compensation }, { account: ACCOUNTS.revenue, amount: -o.amount }];
  if (o.compensation) l.push({ account: ACCOUNTS.compensation, amount: -o.compensation });
  return l;
}

export const prevMonth = (m: string) => { const [y, mm] = m.split('-').map(Number); return mm === 1 ? `${y - 1}-12` : `${y}-${String(mm - 1).padStart(2, '0')}`; };
