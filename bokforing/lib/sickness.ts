// Sjukfrånvaro och rehabilitering: upprepad korttidsfrånvaro (sex tillfällen på tolv månader) och lång sjukfrånvaro.
// En plan för återgång i arbete ska upprättas senast dag 30 om sjukskrivningen väntas pågå minst 60 dagar.

export const REPEAT_OCCASIONS = 6, LONG_DAYS = 30;
export interface Spell { from: string; to: string }
const day = 864e5;
const addDays = (d: string, n: number) => new Date(Date.parse(d + 'T12:00:00Z') + n * day).toISOString().slice(0, 10);
const days = (a: string, b: string) => Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / day) + 1;

/** Slår ihop sjukperioder som ligger dag efter dag (eller inom fem dagar – samma sjukperiod) */
export function spells(list: Spell[]): Spell[] {
  const s = [...list].sort((a, b) => a.from.localeCompare(b.from)), out: Spell[] = [];
  for (const x of s) { const last = out[out.length - 1]; if (last && x.from <= addDays(last.to, 5)) { if (x.to > last.to) last.to = x.to; } else out.push({ ...x }); }
  return out;
}

export function signals(list: Spell[], today: string) {
  const sp = spells(list.map((x) => ({ from: x.from, to: x.to > today ? today : x.to })).filter((x) => x.from <= today));
  const yearAgo = addDays(today, -365);
  const occasions = sp.filter((x) => x.to >= yearAgo).length;
  const current = sp.find((x) => x.to >= addDays(today, -1)) ?? null;
  const longest = sp.filter((x) => x.to >= addDays(today, -60)).reduce((m, x) => Math.max(m, days(x.from, x.to)), 0);
  return {
    occasions, sickDays: sp.filter((x) => x.to >= yearAgo).reduce((s, x) => s + days(x.from < yearAgo ? yearAgo : x.from, x.to), 0),
    currentDays: current ? days(current.from, current.to) : 0, repeated: occasions >= REPEAT_OCCASIONS, long: longest >= LONG_DAYS, planDue: current ? addDays(current.from, LONG_DAYS - 1) : null,
  };
}
