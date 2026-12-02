// Kundkohorter: kunder grupperade efter kvartalet för första köpet, andel som köper igen och kundlivstidsvärde

export const OFFSETS = [1, 2, 4, 8];
export const quarterOf = (d: string) => `${d.slice(0, 4)}-Q${Math.floor((Number(d.slice(5, 7)) - 1) / 3) + 1}`;
const qIndex = (q: string) => Number(q.slice(0, 4)) * 4 + Number(q.slice(6)) - 1;

export interface Sale { customer: number; date: string; net: number }

/** Kohorter med andel kunder som köpt i kvartal +1, +2, +4 och +8 (null när kvartalet inte har passerat) */
export function cohorts(sales: Sale[], today: string) {
  const first = new Map<number, string>(), active = new Map<number, Set<number>>();
  for (const s of [...sales].sort((a, b) => a.date.localeCompare(b.date))) {
    if (!first.has(s.customer)) first.set(s.customer, quarterOf(s.date));
    const set = active.get(s.customer) ?? new Set<number>(); set.add(qIndex(quarterOf(s.date))); active.set(s.customer, set);
  }
  const now = qIndex(quarterOf(today));
  const groups = new Map<string, number[]>();
  for (const [c, q] of first) groups.set(q, [...(groups.get(q) ?? []), c]);
  return [...groups.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([q, cs]) => ({
    quarter: q, customers: cs.length,
    retention: OFFSETS.map((k) => (qIndex(q) + k > now ? null : Math.round((cs.filter((c) => active.get(c)!.has(qIndex(q) + k)).length / cs.length) * 1000) / 10)),
  }));
}

/** Kundlivstidsvärde: genomsnittlig försäljning per kund gånger bruttomarginalen */
export function lifetimeValue(sales: Sale[], grossMargin: number) {
  const per = new Map<number, number>();
  for (const s of sales) per.set(s.customer, (per.get(s.customer) ?? 0) + s.net);
  const n = per.size;
  const avgRevenue = n ? [...per.values()].reduce((a, b) => a + b, 0) / n : 0;
  return { customers: n, avgRevenue: Math.round(avgRevenue), clv: Math.round(avgRevenue * grossMargin) };
}

/** Värdefulla kunder (översta femtedelen efter försäljning) som inte har köpt på 180 dagar */
export function lostValuable(sales: Sale[], today: string) {
  const per = new Map<number, { total: number; last: string }>();
  for (const s of sales) { const p = per.get(s.customer) ?? { total: 0, last: '' }; p.total += s.net; if (s.date > p.last) p.last = s.date; per.set(s.customer, p); }
  const ranked = [...per.entries()].sort((a, b) => b[1].total - a[1].total);
  const top = ranked.slice(0, Math.max(1, Math.ceil(ranked.length / 5)));
  const limit = new Date(Date.parse(today + 'T12:00:00Z') - 180 * 864e5).toISOString().slice(0, 10);
  return top.filter(([, p]) => p.last < limit).map(([customer, p]) => ({ customer, total: p.total, last: p.last }));
}
