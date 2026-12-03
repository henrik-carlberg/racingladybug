// Föräldralön (utfyllnad enligt kollektivavtal): en procentsats av månadslönen under föräldraledighet,
// högst ett visst antal hela månader och bara för den som varit anställd tillräckligt länge när ledigheten börjar.
export interface ParentalRules { percent: number; maxMonths: number; minEmploymentMonths: number; salaryCap: number | null }
export const DEFAULT_RULES: ParentalRules = { percent: 10, maxMonths: 6, minEmploymentMonths: 12, salaryCap: null };
export interface Leave { from: string; to: string; extent: number }

const daysIn = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const toDate = (s: string) => Date.UTC(Number(s.slice(0, 4)), Number(s.slice(5, 7)) - 1, Number(s.slice(8, 10)));

/** Andel av månaden (0–1) som den anställda är föräldraledig, med hänsyn till omfattningen */
export function monthShare(leaves: Leave[], month: string): number {
  const y = Number(month.slice(0, 4)), m = Number(month.slice(5, 7)), n = daysIn(y, m);
  const start = Date.UTC(y, m - 1, 1), end = Date.UTC(y, m - 1, n);
  let s = 0;
  for (const l of leaves) {
    const a = Math.max(start, toDate(l.from)), b = Math.min(end, toDate(l.to));
    if (b >= a) s += (((b - a) / 864e5 + 1) * l.extent) / 100;
  }
  return Math.min(1, Math.round((s / n) * 10000) / 10000);
}

export function monthsBetween(a: string, b: string) {
  const d = (Number(b.slice(0, 4)) - Number(a.slice(0, 4))) * 12 + Number(b.slice(5, 7)) - Number(a.slice(5, 7));
  return Number(b.slice(8, 10)) >= Number(a.slice(8, 10)) ? d : d - 1;
}

export interface MonthRow { month: string; share: number; used: number; amount: number }

/** Föräldralön per månad – förbrukar rätten (i hela månader) i ordning tills taket är nått */
export function schedule(leaves: Leave[], salary: number, start: string | null, rules: ParentalRules): { eligible: boolean; reason: string | null; rows: MonthRow[] } {
  if (!leaves.length) return { eligible: false, reason: null, rows: [] };
  const first = leaves.map((l) => l.from).sort()[0];
  if (!start) return { eligible: false, reason: 'Anställningsdatum saknas', rows: [] };
  if (monthsBetween(start, first) < rules.minEmploymentMonths) return { eligible: false, reason: `Kortare anställning än ${rules.minEmploymentMonths} månader när ledigheten började`, rows: [] };
  const months = new Set<string>();
  for (const l of leaves) {
    let y = Number(l.from.slice(0, 4)), m = Number(l.from.slice(5, 7));
    const ey = Number(l.to.slice(0, 4)), em = Number(l.to.slice(5, 7));
    while (y < ey || (y === ey && m <= em)) { months.add(`${y}-${String(m).padStart(2, '0')}`); m++; if (m > 12) { m = 1; y++; } }
  }
  const base = rules.salaryCap ? Math.min(salary, rules.salaryCap) : salary;
  let left = rules.maxMonths;
  const rows: MonthRow[] = [];
  for (const month of [...months].sort()) {
    const share = monthShare(leaves, month);
    const used = Math.min(share, Math.max(0, left));
    left = Math.round((left - used) * 10000) / 10000;
    rows.push({ month, share, used, amount: Math.round((base * rules.percent * used) / 100) });
  }
  return { eligible: true, reason: null, rows };
}
