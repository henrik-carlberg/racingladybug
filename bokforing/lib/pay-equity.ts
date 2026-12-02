// Lönekartläggning: kön ur personnumret, heltidslön per grupp och jämförelser mellan grupper med lika eller likvärdigt arbete

export type Sex = 'F' | 'M';
/** Näst sista siffran i personnumret: udda = man, jämn = kvinna */
export function sexFromPnr(pnr: string): Sex | null {
  const d = pnr.replace(/\D/g, '');
  if (d.length !== 12 && d.length !== 10) return null;
  return Number(d[d.length - 2]) % 2 === 1 ? 'M' : 'F';
}

/** Månadslön omräknad till heltid (40 timmar) */
export function fullTime(monthly: number, hoursPerWeek: number) {
  return hoursPerWeek > 0 ? Math.round((monthly * 40) / hoursPerWeek) : monthly;
}

export interface Member { sex: Sex | null; salary: number; hours: number }
export interface GroupStat { women: number; men: number; avgWomen: number | null; avgMen: number | null; avg: number | null; diffPct: number | null; womenDominated: boolean }

export function groupStats(members: Member[]): GroupStat {
  const ft = members.map((m) => ({ sex: m.sex, s: fullTime(m.salary, m.hours) }));
  const avg = (xs: number[]) => (xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null);
  const w = ft.filter((m) => m.sex === 'F').map((m) => m.s), mm = ft.filter((m) => m.sex === 'M').map((m) => m.s);
  const avgWomen = avg(w), avgMen = avg(mm);
  const diffPct = avgWomen != null && avgMen != null && avgMen > 0 ? Math.round(((avgMen - avgWomen) / avgMen) * 1000) / 10 : null;
  // Kvinnodominerad: mer än 60 % kvinnor (diskrimineringslagen 3 kap. 10 §)
  return { women: w.length, men: mm.length, avgWomen, avgMen, avg: avg(ft.map((m) => m.s)), diffPct, womenDominated: ft.length > 0 && w.length / ft.length > 0.6 };
}

export interface GroupIn { id: number; name: string; level: number; stat: GroupStat }
export interface Finding { groupId: number; kind: 'gap' | 'equivalent'; text: string }

/** Skillnader att analysera: lika arbete (inom gruppen) och kvinnodominerade grupper mot grupper med lägre eller samma värdering men högre lön */
export function findings(groups: GroupIn[], threshold: number): Finding[] {
  const out: Finding[] = [];
  for (const g of groups) {
    if (g.stat.diffPct != null && Math.abs(g.stat.diffPct) > threshold)
      out.push({ groupId: g.id, kind: 'gap', text: `${g.name}: ${g.stat.diffPct > 0 ? 'kvinnor' : 'män'} har ${Math.abs(g.stat.diffPct).toLocaleString('sv-SE')} % lägre snittlön` });
    if (!g.stat.womenDominated || g.stat.avg == null) continue;
    for (const h of groups) {
      if (h.id === g.id || h.stat.womenDominated || h.stat.avg == null || h.level > g.level) continue;
      if (h.stat.avg > g.stat.avg) out.push({ groupId: g.id, kind: 'equivalent', text: `${g.name} (kvinnodominerad, nivå ${g.level}) har lägre snittlön än ${h.name} (nivå ${h.level})` });
    }
  }
  return out;
}

/** Skriftlig dokumentation krävs för arbetsgivare med minst tio anställda */
export const DOCUMENTATION_FROM = 10;
