// Semesterplanering: veckor juni–augusti, hur många som är lediga per vecka och om alla får fyra veckor i följd.

export interface Leave { employee: number; from: string; to: string; status: 'approved' | 'requested' }
const day = 864e5;
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
const t0 = (d: string) => Date.parse(d + 'T12:00:00Z');

/** Måndagar i veckor som har dagar i juni–augusti */
export function summerWeeks(year: number): string[] {
  let t = t0(`${year}-06-01`); while (new Date(t).getUTCDay() !== 1) t -= day;
  const out: string[] = []; for (; iso(t) <= `${year}-08-31`; t += 7 * day) out.push(iso(t));
  return out;
}

/** Arbetsdagar (mån–fre) i perioden */
const weekdays = (from: string, to: string) => { const out: string[] = []; for (let t = t0(from); iso(t) <= to; t += day) { const d = new Date(t).getUTCDay(); if (d !== 0 && d !== 6) out.push(iso(t)); } return out; };

/** Lediga per vecka (minst tre arbetsdagar ledig räknas som ledig veckan) */
export function awayPerWeek(leaves: Leave[], weeks: string[]) {
  return weeks.map((w) => {
    const days = weekdays(w, iso(t0(w) + 4 * day));
    const who = new Set(leaves.filter((l) => days.filter((d) => d >= l.from && d <= l.to).length >= 3).map((l) => l.employee));
    return { week: w, employees: [...who] };
  });
}

/** Längsta följd av lediga arbetsdagar juni–augusti (helger bryter inte följden) */
export function longestSummerRun(leaves: Leave[], year: number) {
  const off = new Set(leaves.flatMap((l) => weekdays(l.from, l.to)));
  let best = 0, cur = 0;
  for (const d of weekdays(`${year}-06-01`, `${year}-08-31`)) { if (off.has(d)) { cur++; best = Math.max(best, cur); } else cur = 0; }
  return best;
}
export const FOUR_WEEKS = 20;
