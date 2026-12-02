import { requireCompany } from '@/lib/server/auth';
import { kr } from '@/lib/format';
import { overview } from '@/lib/services/hr-figures';

export const dynamic = 'force-dynamic';
const n = (v: number | null, suffix = '') => (v == null ? '–' : `${v.toLocaleString('sv-SE')}${suffix}`);

export default async function HrFigures({ params }: { params: Promise<{ cid: string }> }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'payroll' });
  const o = await overview(company.id);
  const rows: [string, (f: (typeof o.years)[number]) => string, string][] = [
    ['Anställda vid periodens slut', (f) => n(f.headcount), 'headcount'],
    ['Medelantal anställda', (f) => n(f.average), 'average'],
    ['Årsarbetare', (f) => n(f.fte), 'fte'],
    ['Avgångar', (f) => n(f.leavers), 'leavers'],
    ['Personalomsättning', (f) => n(f.turnover, ' %'), 'turnover'],
    ['Sjukfrånvaro', (f) => n(f.sickPct, ' %'), 'sick'],
    ['Genomsnittlig anställningstid', (f) => n(f.tenure, ' år'), 'tenure'],
    ['Personalkostnad per årsarbetare', (f) => (f.costPerEmployee == null ? '–' : kr(f.costPerEmployee)), 'cost'],
    ['Personalkostnad av omsättningen', (f) => n(f.costShare, ' %'), 'share'],
  ];
  return (
    <div style={{ maxWidth: 900 }}>
      <h1>Personalnyckeltal</h1>
      <p className="small">Per kalenderår (innevarande år till och med i dag) ur anställningsregistret, frånvaroregistret och bokföringen (personalkostnader 70–76, omsättning 30–37). Personalomsättning = avgångar delat med medelantalet anställda. Sjukfrånvaro = sjukdagar (vardagar) av möjlig arbetstid för årsarbetarna.</p>
      {o.years.length === 0 ? <p className="muted">Inga anställda ännu.</p> : <table className="small hr-table"><thead><tr><th></th>{o.years.map((f) => <th key={f.year} className="num">{f.year}</th>)}</tr></thead>
        <tbody>{rows.map(([label, fn, key]) => <tr key={key} className="hr-row" data-key={key}><td>{label}</td>{o.years.map((f) => <td key={f.year} className="num" data-year={f.year}>{fn(f)}</td>)}</tr>)}</tbody></table>}
    </div>
  );
}
