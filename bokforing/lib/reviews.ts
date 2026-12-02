// Medarbetarsamtal: när nästa samtal ska hållas och vilka mål som snart ska följas upp

export const REVIEW_QUESTIONS = [
  'Hur har det gått sedan förra samtalet – vad är du mest nöjd med?',
  'Vad har varit svårt, och vad behöver du för att lyckas bättre?',
  'Hur fungerar samarbetet med kollegor och chef?',
  'Hur är arbetsbelastning och arbetsmiljö?',
  'Vilken kompetens vill du utveckla det närmaste året?',
  'Vilka mål ska vi sätta till nästa samtal?',
];

const addDays = (d: string, n: number) => new Date(Date.parse(d + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);

/** Ett samtal om året: förfallet om senaste hållna samtal är äldre än ett år (eller inget hållits efter 90 dagars anställning)
 *  eller om ett planerat samtal har passerat utan att hållas */
export function reviewStatus(o: { lastHeld: string | null; planned: string | null; start: string | null; today: string }): 'ok' | 'due' | 'overdue' {
  if (o.planned && o.planned < o.today) return 'overdue';
  const dueFrom = o.lastHeld ? addDays(o.lastHeld, 365) : o.start ? addDays(o.start, 90) : null;
  if (!dueFrom || dueFrom > o.today) return 'ok';
  return o.planned ? 'due' : 'overdue';
}

/** Öppna mål med slutdatum inom 30 dagar eller passerat */
export function goalsDueSoon<T extends { status: string; due_date: string | null }>(goals: T[], today: string): T[] {
  const limit = addDays(today, 30);
  return goals.filter((g) => g.status === 'open' && g.due_date && g.due_date <= limit);
}
