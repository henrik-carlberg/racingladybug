// Anställningsstöd från Arbetsförmedlingen: stöd per månad = procent av lönekostnaden (bruttolön + arbetsgivaravgift),
// högst på en lönekostnad upp till taket och högst månadens maxbelopp enligt beslutet. Ren logik, öre.

export type SupportKind = 'nystart' | 'lonebidrag' | 'introduktion' | 'other';
export const SUPPORT_LABELS: Record<SupportKind, string> = { nystart: 'Nystartsjobb', lonebidrag: 'Lönebidrag', introduktion: 'Introduktionsjobb', other: 'Annat stöd' };
export const SUPPORT_RECEIVABLE = 1680;
export const SUPPORT_INCOME = 3988;

export interface Support { percent: number; costCap: number | null; monthlyMax: number | null; from: string; to: string }

/** Månader (ÅÅÅÅ-MM) som beslutet omfattar */
export function supportMonths(from: string, to: string): string[] {
  const out: string[] = [];
  let y = Number(from.slice(0, 4)), m = Number(from.slice(5, 7));
  const endKey = to.slice(0, 7);
  for (let i = 0; i < 240; i++) {
    const k = `${y}-${String(m).padStart(2, '0')}`;
    if (k > endKey) break;
    out.push(k);
    if (++m > 12) { m = 1; y++; }
  }
  return out;
}

const daysIn = (month: string) => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();

/** Andel av månaden som beslutet gäller (beslut som börjar eller slutar mitt i månaden) */
export function monthCoverage(month: string, from: string, to: string): number {
  const d = daysIn(month);
  const first = `${month}-01`, last = `${month}-${String(d).padStart(2, '0')}`;
  const a = from > first ? Number(from.slice(8, 10)) : 1;
  const b = to < last ? Number(to.slice(8, 10)) : d;
  if (from > last || to < first || b < a) return 0;
  return (b - a + 1) / d;
}

/** Stöd för en månad givet lönekostnaden */
export function supportForMonth(s: Support, month: string, cost: number): number {
  const cov = monthCoverage(month, s.from, s.to);
  if (cov <= 0 || cost <= 0) return 0;
  const base = s.costCap != null ? Math.min(cost, Math.round(s.costCap * cov)) : cost;
  let amount = Math.round((base * s.percent) / 100);
  if (s.monthlyMax != null) amount = Math.min(amount, Math.round(s.monthlyMax * cov));
  return amount;
}

/** Dagar kvar till beslutets slut */
export function daysLeft(to: string, today: string): number {
  return Math.round((Date.parse(to) - Date.parse(today)) / 86400000);
}
