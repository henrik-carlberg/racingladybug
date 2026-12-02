// Mål för nyckeltal: utfall per månad mot mål med trafikljus (grön = uppfyllt, gul = inom 10 %, röd = längre ifrån)

export type TargetMetric = 'revenue' | 'gross' | 'operating' | 'dso' | 'cash';
export const TARGET_METRICS: Record<TargetMetric, { label: string; unit: 'kr' | '%' | 'dagar'; better: 'higher' | 'lower' }> = {
  revenue: { label: 'Omsättning per månad', unit: 'kr', better: 'higher' },
  gross: { label: 'Bruttomarginal', unit: '%', better: 'higher' },
  operating: { label: 'Rörelsemarginal', unit: '%', better: 'higher' },
  dso: { label: 'Kundkredittid (DSO)', unit: 'dagar', better: 'lower' },
  cash: { label: 'Likvida medel vid månadens slut', unit: 'kr', better: 'higher' },
};
export const isTargetMetric = (m: string): m is TargetMetric => m in TARGET_METRICS;

export type Light = 'green' | 'yellow' | 'red' | 'none';

export function light(metric: TargetMetric, value: number | null, target: number): Light {
  if (value == null || !Number.isFinite(value)) return 'none';
  const higher = TARGET_METRICS[metric].better === 'higher';
  if (higher ? value >= target : value <= target) return 'green';
  const margin = Math.abs(target) * 0.1;
  if (higher ? value >= target - margin : value <= target + margin) return 'yellow';
  return 'red';
}

/** Trend: ändring mellan de tre senaste och de tre föregående månaderna, positiv = åt rätt håll */
export function trend(metric: TargetMetric, values: (number | null)[]): 'better' | 'worse' | 'flat' | null {
  const v = values.filter((x): x is number => x != null);
  if (v.length < 6) return null;
  const avg = (a: number[]) => a.reduce((s, x) => s + x, 0) / a.length;
  const d = avg(v.slice(-3)) - avg(v.slice(-6, -3));
  if (Math.abs(d) < 1e-9) return 'flat';
  const good = TARGET_METRICS[metric].better === 'higher' ? d > 0 : d < 0;
  return good ? 'better' : 'worse';
}

/** Månadsvärden ur bokföringen: försäljning, varukostnad, rörelseresultat, kundfordringar och kassa per månad */
export interface MonthFigures { month: string; sales: number; goods: number; operating: number; receivables: number; cash: number; sales12: number }
export function monthValue(metric: TargetMetric, m: MonthFigures): number | null {
  switch (metric) {
    case 'revenue': return Math.round(m.sales) / 100;
    case 'gross': return m.sales ? Math.round(((m.sales - m.goods) / m.sales) * 1000) / 10 : null;
    case 'operating': return m.sales ? Math.round((m.operating / m.sales) * 1000) / 10 : null;
    case 'dso': return m.sales12 > 0 ? Math.round((m.receivables / m.sales12) * 365) : null;
    case 'cash': return Math.round(m.cash) / 100;
  }
}

/** Röd två avslutade månader i rad */
export const redTwice = (lights: Light[]) => lights.length >= 2 && lights[lights.length - 1] === 'red' && lights[lights.length - 2] === 'red';
