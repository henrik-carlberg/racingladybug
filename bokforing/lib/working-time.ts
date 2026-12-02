// Arbetstidslagen: dygnsvila (11 h), veckovila (36 h per sjudagarsperiod) och allmän övertid (48 h per fyra veckor, 200 h per kalenderår).
// Arbetspass anges som lokal tid ("YYYY-MM-DDTHH:MM") och räknas som minuter sedan epoken utan tidszon.

export const DAILY_REST_H = 11, WEEKLY_REST_H = 36, OT_4W_H = 48, OT_YEAR_H = 200;
const H = 60, D = 24 * H;
export const toMin = (s: string) => Math.round(Date.parse(s.length === 16 ? s + ':00Z' : s + 'Z') / 60000);
export const fromMin = (m: number) => new Date(m * 60000).toISOString().slice(0, 16);

export interface Interval { start: number; end: number }

/** Slår ihop överlappande eller angränsande pass */
export function merge(list: Interval[]): Interval[] {
  const s = [...list].filter((i) => i.end > i.start).sort((a, b) => a.start - b.start);
  const out: Interval[] = [];
  for (const i of s) { const last = out[out.length - 1]; if (last && i.start <= last.end) last.end = Math.max(last.end, i.end); else out.push({ ...i }); }
  return out;
}

/** Dygnsvila: vila mellan pass som slutar en dag och börjar en senare dag ska vara minst 11 timmar */
export function dailyRest(list: Interval[]) {
  const m = merge(list), out: { date: string; restHours: number }[] = [];
  for (let i = 1; i < m.length; i++) {
    const gap = m[i].start - m[i - 1].end;
    if (fromMin(m[i].start).slice(0, 10) > fromMin(m[i - 1].end).slice(0, 10) && gap < DAILY_REST_H * H) out.push({ date: fromMin(m[i].start).slice(0, 10), restHours: Math.round((gap / H) * 10) / 10 });
  }
  return out;
}

/** Måndag 00:00 för veckan som minuten ligger i */
const weekStart = (min: number) => { const d = new Date(min * 60000); const dow = (d.getUTCDay() + 6) % 7; return Math.floor(min / D) * D - dow * D; };

/** Veckovila: längsta sammanhängande ledighet i varje vecka (måndag–söndag) med arbete ska vara minst 36 timmar */
export function weeklyRest(list: Interval[]) {
  const m = merge(list), weeks = new Set(m.map((i) => weekStart(i.start))), out: { week: string; longestRestHours: number }[] = [];
  for (const ws of [...weeks].sort((a, b) => a - b)) {
    const we = ws + 7 * D;
    const inside = m.filter((i) => i.end > ws && i.start < we).map((i) => ({ start: Math.max(i.start, ws), end: Math.min(i.end, we) }));
    let longest = 0, cursor = ws;
    for (const i of inside) { longest = Math.max(longest, i.start - cursor); cursor = Math.max(cursor, i.end); }
    longest = Math.max(longest, we - cursor);
    if (longest < WEEKLY_REST_H * H) out.push({ week: fromMin(ws).slice(0, 10), longestRestHours: Math.round((longest / H) * 10) / 10 });
  }
  return out;
}

/** Övertid: arbetad tid per vecka över den ordinarie veckoarbetstiden */
export function overtime(list: Interval[], hoursPerWeek: number, year: number) {
  const perWeek = new Map<number, number>();
  for (const i of merge(list)) for (let t = i.start; t < i.end;) {
    const ws = weekStart(t), stop = Math.min(i.end, ws + 7 * D);
    perWeek.set(ws, (perWeek.get(ws) ?? 0) + (stop - t)); t = stop;
  }
  const weeks = [...perWeek.entries()].sort((a, b) => a[0] - b[0]).map(([ws, min]) => ({ ws, ot: Math.max(0, min / H - hoursPerWeek) }));
  // Veckan räknas till det år då veckans torsdag infaller (som ISO-veckor)
  const yearOt = weeks.filter((w) => new Date((w.ws + 3 * D) * 60000).getUTCFullYear() === year).reduce((s, w) => s + w.ot, 0);
  let max4w = 0, max4wFrom = '';
  for (const w of weeks) {
    const sum = weeks.filter((x) => x.ws >= w.ws && x.ws < w.ws + 28 * D).reduce((s, x) => s + x.ot, 0);
    if (sum > max4w) { max4w = sum; max4wFrom = fromMin(w.ws).slice(0, 10); }
  }
  const r = (x: number) => Math.round(x * 10) / 10;
  return { yearHours: r(yearOt), max4wHours: r(max4w), max4wFrom, overYear: yearOt > OT_YEAR_H, over4w: max4w > OT_4W_H, nearYear: yearOt >= OT_YEAR_H * 0.8 && yearOt <= OT_YEAR_H };
}
