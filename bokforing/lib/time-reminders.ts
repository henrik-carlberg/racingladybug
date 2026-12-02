// Påminnelser om tidrapportering: förväntad tid enligt schema eller veckoarbetstid, minus frånvaro, jämfört med rapporterad tid

const day = 864e5;
const t0 = (d: string) => Date.parse(d + 'T12:00:00Z');
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);

/** Måndag i senast avslutade vecka */
export function lastWeek(today: string) {
  let t = t0(today); while (new Date(t).getUTCDay() !== 1) t -= day;
  return iso(t - 7 * day);
}

/** Arbetsdagar (mån–fre) i veckan som inte är frånvaro */
export function workdaysLeft(week: string, absence: { from: string; to: string }[]) {
  let n = 0;
  for (let i = 0; i < 5; i++) { const d = iso(t0(week) + i * day); if (!absence.some((a) => d >= a.from && d <= a.to)) n++; }
  return n;
}

/** Förväntade minuter: schemalagd tid om det finns pass, annars veckoarbetstiden fördelad på arbetsdagar utan frånvaro */
export function expectedMinutes(o: { scheduledMinutes: number; hoursPerWeek: number; week: string; absence: { from: string; to: string }[] }) {
  if (o.scheduledMinutes > 0) return o.scheduledMinutes;
  return Math.round((o.hoursPerWeek * 60 * workdaysLeft(o.week, o.absence)) / 5);
}

/** Saknas mer än en timme räknas veckan som ofullständig */
export const missing = (expected: number, reported: number) => (expected - reported > 60 ? expected - reported : 0);
