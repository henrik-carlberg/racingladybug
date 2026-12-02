// Avskrivnings- och investeringsprognos: linjär avskrivning per månad för befintliga tillgångar och planerade investeringar. Belopp i öre.
export type Asset = { id: number; name: string; cost: number; residual: number; lifeMonths: number; depStart: string; booked: number; account: number };
export type Plan = { id: number; name: string; amount: number; residual: number; lifeYears: number; start: string };
const ym = (d: string) => d.slice(0, 7);
const addM = (m: string, n: number) => { const [y, mo] = m.split('-').map(Number); const t = y * 12 + mo - 1 + n; return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`; };

/** Avskrivning per månad (ÅÅÅÅ-MM) från och med fromMonth i months månader */
export function schedule(a: { cost: number; residual: number; lifeMonths: number; depStart: string; booked: number }, fromMonth: string, months: number) {
  const monthly = (a.cost - a.residual) / a.lifeMonths;
  let left = Math.max(0, a.cost - a.residual - a.booked);
  const out = new Map<string, number>();
  for (let i = 0; i < months && left > 0; i++) {
    const m = addM(fromMonth, i);
    if (m < ym(a.depStart)) continue;
    const d = Math.min(left, Math.round(monthly));
    out.set(m, d); left -= d;
  }
  return out;
}

export function forecast(assets: Asset[], plans: Plan[], fromMonth: string, years = 5) {
  const months = years * 12, startYear = Number(fromMonth.slice(0, 4));
  const rows = Array.from({ length: years + 1 }, (_, i) => ({ year: startYear + i, existing: 0, planned: 0, acquisitions: 0 }));
  const row = (m: string) => rows.find((r) => r.year === Number(m.slice(0, 4)));
  const byMonth = new Map<string, Map<number, number>>(); // månad → konto → belopp
  const add = (m: string, account: number, v: number) => { const x = byMonth.get(m) ?? new Map(); x.set(account, (x.get(account) ?? 0) + v); byMonth.set(m, x); };
  for (const a of assets) for (const [m, d] of schedule(a, fromMonth, months)) { const r = row(m); if (r) r.existing += d; add(m, a.account, d); }
  for (const p of plans) {
    const start = ym(p.start) < fromMonth ? fromMonth : ym(p.start);
    const ra = row(start); if (ra) ra.acquisitions += p.amount;
    for (const [m, d] of schedule({ cost: p.amount, residual: p.residual, lifeMonths: p.lifeYears * 12, depStart: `${start}-01`, booked: 0 }, fromMonth, months)) { const r = row(m); if (r) r.planned += d; add(m, 7832, d); }
  }
  const out = rows.filter((r) => r.existing || r.planned || r.acquisitions || r.year < startYear + years);
  return { rows: out.slice(0, years), byMonth };
}
export const bookValue = (a: { cost: number; booked: number }) => a.cost - a.booked;
