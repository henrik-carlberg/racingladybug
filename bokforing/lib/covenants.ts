// Lånevillkor (kovenanter): nyckeltal ur bokföringen mot bankens gränser. Belopp i öre.
export type Metric = 'equity_ratio' | 'net_debt_ebitda' | 'interest_cover' | 'min_cash';
export const METRICS: Record<Metric, { label: string; unit: string; min: boolean; explain: string }> = {
  equity_ratio: { label: 'Soliditet', unit: '%', min: true, explain: 'Justerat eget kapital (inkl. 79,4 % av obeskattade reserver) i procent av balansomslutningen' },
  net_debt_ebitda: { label: 'Nettoskuld/EBITDA', unit: 'ggr', min: false, explain: 'Räntebärande skulder minus likvida medel, delat med rörelseresultat före avskrivningar senaste 12 månaderna' },
  interest_cover: { label: 'Räntetäckningsgrad', unit: 'ggr', min: true, explain: 'Rörelseresultat senaste 12 månaderna delat med räntekostnaderna' },
  min_cash: { label: 'Likvida medel', unit: 'kr', min: true, explain: 'Kassa, bank och kortfristiga placeringar' },
};

const range = (m: Map<number, number>, a: number, b: number) => [...m].filter(([n]) => n >= a && n <= b).reduce((s, [, v]) => s + Number(v), 0);
const r2 = (x: number) => Math.round(x * 100) / 100;

/** balance: ackumulerade saldon (debet − kredit) vid datumet; result: resultatkonton senaste 12 månaderna */
export function compute(balance: Map<number, number>, result: Map<number, number>): Record<Metric, number | null> {
  const assets = range(balance, 1000, 1999);
  const equity = -range(balance, 2000, 2099) - range(balance, 2100, 2199) * 0.794;
  const cash = range(balance, 1800, 1999);
  const debt = -(range(balance, 2300, 2399) + range(balance, 2410, 2419));
  const ebit = -range(result, 3000, 7999);
  const ebitda = ebit + range(result, 7700, 7899);
  const interest = range(result, 8400, 8499);
  return {
    equity_ratio: assets > 0 ? r2(equity / assets * 100) : null,
    net_debt_ebitda: ebitda > 0 ? r2((debt - cash) / ebitda) : null,
    interest_cover: interest > 0 ? r2(ebit / interest) : null,
    min_cash: cash,
  };
}

/** Marginal mot gränsen i procent av gränsen (negativ = brott) */
export function headroom(metric: Metric, value: number | null, threshold: number) {
  if (value == null) return null;
  const diff = METRICS[metric].min ? value - threshold : threshold - value;
  if (threshold === 0) return diff === 0 ? 0 : diff > 0 ? 100 : -100;
  return r2(diff / Math.abs(threshold) * 100);
}
export type Status = 'ok' | 'warning' | 'breach' | 'unknown';
export function status(metric: Metric, value: number | null, threshold: number, projected: number | null): Status {
  const h = headroom(metric, value, threshold);
  if (h == null) return 'unknown';
  if (h < 0) return 'breach';
  const hp = headroom(metric, projected, threshold);
  return h < 10 || (hp != null && hp < 0) ? 'warning' : 'ok';
}
/** Linjär trend genom historiska punkter (äldst först), ett steg framåt per kvartal */
export function project(values: (number | null)[], steps = 1) {
  const pts = values.map((v, i) => [i, v] as const).filter((p): p is readonly [number, number] => p[1] != null);
  if (pts.length < 2) return pts.length ? pts[pts.length - 1][1] : null;
  const n = pts.length, sx = pts.reduce((s, p) => s + p[0], 0), sy = pts.reduce((s, p) => s + p[1], 0);
  const sxy = pts.reduce((s, p) => s + p[0] * p[1], 0), sxx = pts.reduce((s, p) => s + p[0] * p[0], 0);
  const k = (n * sxy - sx * sy) / (n * sxx - sx * sx || 1), m = (sy - k * sx) / n;
  return r2(m + k * (values.length - 1 + steps));
}

/** Kvartalsslut före datumet, äldst först */
export function quarterEnds(t: string, n = 4) {
  const [y, m] = t.split('-').map(Number);
  let q = Math.floor((m - 1) / 3), yy = y;
  const out: string[] = [];
  for (let i = 0; i < n; i++) {
    q--; if (q < 0) { q = 3; yy--; }
    const end = new Date(Date.UTC(yy, q * 3 + 3, 0)).toISOString().slice(0, 10);
    out.unshift(end);
  }
  return out;
}
