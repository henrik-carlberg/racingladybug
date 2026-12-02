// Personalnyckeltal per år: antal anställda, årsarbetare, personalomsättning, sjukfrånvaro och anställningstid

export interface Emp { start: string | null; end: string | null; hoursPerWeek: number }
const day = 864e5;
const t0 = (d: string) => Date.parse(d + 'T12:00:00Z');
const employedOn = (e: Emp, d: string) => (!e.start || e.start <= d) && (!e.end || e.end >= d);

/** Anställda vid varje månadsslut under året (till och med "upTo") */
function monthEnds(year: number, upTo: string) {
  const out: string[] = [];
  for (let m = 1; m <= 12; m++) { const d = new Date(Date.UTC(year, m, 0)).toISOString().slice(0, 10); if (d <= upTo) out.push(d); else { if (out.length === 0 || out[out.length - 1] < upTo) out.push(upTo); break; } }
  return out;
}
const weekdays = (from: string, to: string) => { let n = 0; for (let t = t0(from); t <= t0(to); t += day) { const w = new Date(t).getUTCDay(); if (w !== 0 && w !== 6) n++; } return n; };

export function hrFigures(emps: Emp[], sick: { from: string; to: string }[], year: number, today: string, personnelCost: number, revenue: number) {
  const end = `${year}-12-31` < today ? `${year}-12-31` : today, start = `${year}-01-01`;
  const ends = monthEnds(year, end);
  const avg = ends.length ? ends.reduce((s, d) => s + emps.filter((e) => employedOn(e, d)).length, 0) / ends.length : 0;
  const fte = ends.length ? ends.reduce((s, d) => s + emps.filter((e) => employedOn(e, d)).reduce((a, e) => a + Math.min(1, e.hoursPerWeek / 40), 0), 0) / ends.length : 0;
  const leavers = emps.filter((e) => e.end && e.end >= start && e.end <= end).length;
  const atEnd = emps.filter((e) => employedOn(e, end));
  const tenure = atEnd.length ? atEnd.reduce((s, e) => s + (e.start ? (t0(end) - t0(e.start)) / (365.25 * day) : 0), 0) / atEnd.length : 0;
  const possible = Math.round(fte * weekdays(start, end));
  const sickDays = sick.reduce((s, x) => { const f = x.from < start ? start : x.from, t = x.to > end ? end : x.to; return f <= t ? s + weekdays(f, t) : s; }, 0);
  const r1 = (x: number) => Math.round(x * 10) / 10;
  return { year, headcount: atEnd.length, average: r1(avg), fte: r1(fte), leavers, turnover: avg > 0 ? r1((leavers / avg) * 100) : null, sickPct: possible > 0 ? r1((sickDays / possible) * 100) : null,
    tenure: r1(tenure), costPerEmployee: fte > 0 ? Math.round(personnelCost / fte) : null, costShare: revenue > 0 ? r1((personnelCost / revenue) * 100) : null };
}
