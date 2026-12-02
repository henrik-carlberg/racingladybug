import Link from 'next/link';
import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { TARGET_METRICS, type TargetMetric } from '@/lib/kpi-targets';
import { overview } from '@/lib/services/kpi-targets';
import { targetAction } from './actions';

export const dynamic = 'force-dynamic';
const fmt = (v: number | null, unit: string) => (v == null ? '–' : `${v.toLocaleString('sv-SE')}${unit === 'kr' ? ' kr' : unit === '%' ? ' %' : ' d'}`);
const TREND = { better: '↗ bättre', worse: '↘ sämre', flat: '→ oförändrat' } as const;

export default async function Targets({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const o = await overview(company.id);
  const id = company.id;
  return (
    <div style={{ maxWidth: 1200 }}>
      <h1>Mål för nyckeltal</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Sätt mål och följ utfallet månad för månad. Grönt = målet nått, gult = inom 10 %, rött = längre ifrån. Ett nyckeltal som är rött två avslutade månader i rad hamnar på att göra-listan. Gränsvärden med larm finns under <Link href={`/c/${id}/nyckeltal/larm`}>Nyckeltalslarm</Link>.</p>
      <form action={targetAction.bind(null, id)} className="row card">
        <label>Nyckeltal<select name="metric">{(Object.keys(TARGET_METRICS) as TargetMetric[]).map((m) => <option key={m} value={m}>{TARGET_METRICS[m].label} ({TARGET_METRICS[m].unit})</option>)}</select></label>
        <label>Mål<input name="target" inputMode="decimal" placeholder="tomt tar bort målet" /></label>
        <div><button>Spara mål</button></div>
      </form>
      {o.reds.length > 0 && <p className="flash error kt-reds">Rött två månader i rad: {o.reds.join(', ')}</p>}
      {o.rows.length === 0 ? <p className="muted">Inga mål ännu.</p> : <div style={{ overflowX: 'auto' }}><table className="small kt-table">
        <thead><tr><th>Nyckeltal</th><th className="num">Mål</th>{o.months.map((m) => <th key={m} className="num">{m.slice(2)}</th>)}<th>Trend</th></tr></thead>
        <tbody>{o.rows.map((r) => <tr key={r.metric} className="kt-row" data-metric={r.metric} data-light={r.lastCompleted}><td>{r.label}</td><td className="num">{fmt(r.target, r.unit)}</td>
          {r.values.map((v, i) => <td key={i} className={`num kt-${r.lights[i]}`} data-light={r.lights[i]} style={{ background: r.lights[i] === 'green' ? 'var(--ok-bg, #e6f4ea)' : r.lights[i] === 'yellow' ? 'var(--warn-bg, #fff4d6)' : r.lights[i] === 'red' ? 'var(--danger-bg, #fde7e7)' : undefined }}>{fmt(v, r.unit)}</td>)}
          <td>{r.trend ? TREND[r.trend] : '–'}</td></tr>)}</tbody>
      </table></div>}
    </div>
  );
}
