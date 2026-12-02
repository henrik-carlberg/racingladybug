// NPS: andel ambassadörer (9–10) minus andel kritiker (0–6), i procentenheter.
export type Group = 'promoter' | 'passive' | 'detractor';
export const group = (score: number): Group => (score >= 9 ? 'promoter' : score >= 7 ? 'passive' : 'detractor');
export function nps(scores: number[]) {
  if (!scores.length) return null;
  const p = scores.filter((s) => s >= 9).length, d = scores.filter((s) => s <= 6).length;
  return Math.round((p - d) / scores.length * 100);
}
export function byMonth(rows: { month: string; score: number }[]) {
  const m = new Map<string, number[]>();
  for (const r of rows) m.set(r.month, [...(m.get(r.month) ?? []), r.score]);
  return [...m].sort((a, b) => a[0].localeCompare(b[0])).map(([month, s]) => ({ month, answers: s.length, nps: nps(s) }));
}
export function surveyText(o: { company: string; customer: string; question: string; url: string }) {
  return `Hej ${o.customer},\n\nTack för att du anlitar ${o.company}. Vi vill gärna veta vad du tycker – det tar bara en halv minut.\n\n${o.question}\n${o.url}\n\nTack på förhand!\n${o.company}`;
}
