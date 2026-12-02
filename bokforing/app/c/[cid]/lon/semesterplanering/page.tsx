import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { overview } from '@/lib/services/vacation-planning';
import { decideAction, maxAwayAction } from './actions';

export const dynamic = 'force-dynamic';
const CELL = { approved: ['■', 'var(--ok, #2e7d32)'], requested: ['□', 'var(--warn, #b7791f)'], none: ['', ''] } as const;

export default async function VacationPlanning({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'payroll' });
  const o = await overview(company.id);
  const id = company.id;
  return (
    <div style={{ maxWidth: 1200 }}>
      <h1>Semesterplanering {o.year}</h1>
      <Flash searchParams={searchParams} />
      <p className="small">De anställda ansöker om semester under Mina sidor. Här syns sommarens veckor (■ godkänd, □ ansökt), veckor där fler än tillåtet är lediga samtidigt och om alla får fyra veckor i följd under juni–augusti, som semesterlagen ger rätt till om inget annat avtalats.</p>
      <form action={maxAwayAction.bind(null, id)} className="row card"><label>Högst lediga samma vecka<input name="max_away" type="number" min={1} defaultValue={o.maxAway} /></label><div><button>Spara</button></div></form>
      <div className="row">
        <div className={`card stat ${o.conflicts.length ? 'warn' : ''}`}><div className="label">Veckor med för många lediga</div><div className="value vp-conflicts">{o.conflicts.length}</div></div>
        <div className={`card stat ${o.missingFour ? 'warn' : ''}`}><div className="label">Saknar fyra veckor i följd</div><div className="value vp-missing">{o.missingFour}</div></div>
        <div className="card stat"><div className="label">Ansökningar att hantera</div><div className="value vp-pending">{o.pending.length}</div></div>
      </div>
      {o.pending.length > 0 && <table className="small"><thead><tr><th>Anställd</th><th>Period</th><th>Krock</th><th></th></tr></thead>
        <tbody>{o.pending.map((p) => <tr key={p.id} className="vp-request" data-name={p.employeeName} data-clash={p.clash.length ? '1' : '0'}><td>{p.employeeName}</td><td>{p.from} – {p.to}</td>
          <td>{p.clash.length ? <span className="badge warn">För många lediga v. {p.clash.join(', ')}</span> : '–'}</td>
          <td className="row" style={{ gap: '.3rem' }}><form action={decideAction.bind(null, id, p.id, true)}><button className="secondary">Godkänn</button></form><form action={decideAction.bind(null, id, p.id, false)}><button className="link">Avslå</button></form></td></tr>)}</tbody></table>}
      <div style={{ overflowX: 'auto' }}><table className="small vp-grid">
        <thead><tr><th>Anställd</th>{o.weeks.map((w) => <th key={w} className="num" style={o.conflicts.includes(w) ? { color: 'var(--danger)' } : undefined}>{w.slice(5)}</th>)}<th>Fyra veckor</th></tr></thead>
        <tbody>{o.rows.map((r) => <tr key={r.id} className="vp-row" data-name={r.name} data-four={r.fourWeeks ? '1' : '0'}><td>{r.name}</td>
          {r.perWeek.map((s, i) => <td key={i} className="num" data-week={o.weeks[i]} data-state={s} style={{ color: CELL[s][1] }}>{CELL[s][0]}</td>)}
          <td>{r.fourWeeks ? '✓' : `${r.run} dagar i följd`}</td></tr>)}
          <tr><td className="muted">Lediga</td>{o.away.map((w) => <td key={w.week} className="num vp-count" data-week={w.week}>{w.count || ''}</td>)}<td></td></tr></tbody>
      </table></div>
    </div>
  );
}
