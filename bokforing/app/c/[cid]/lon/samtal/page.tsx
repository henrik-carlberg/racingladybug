import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { today } from '@/lib/format';
import { REVIEW_QUESTIONS } from '@/lib/reviews';
import { overview } from '@/lib/services/reviews';
import { followUpAction, holdAction, planAction } from './actions';

export const dynamic = 'force-dynamic';
const STATUS = { ok: ['I tid', 'ok'], due: ['Planerat', ''], overdue: ['Förfallet', 'danger'] } as const;
const GOAL = { open: 'Pågår', met: 'Uppfyllt', not_met: 'Inte uppfyllt' } as Record<string, string>;

export default async function Reviews({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'payroll' });
  const o = await overview(company.id);
  const id = company.id, t = today();
  const planned = o.employees.filter((e) => e.plannedId);
  return (
    <div style={{ maxWidth: 1100 }}>
      <h1>Medarbetarsamtal</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Ett samtal om året med varje anställd (nyanställda efter tre månader). Anteckningar och mål sparas här och målen följs upp vid slutdatumet. Förfallna samtal och mål som snart ska följas upp syns på att göra-listan.</p>
      <div className="row">
        <div className={`card stat ${o.overdue ? 'warn' : ''}`}><div className="label">Förfallna samtal</div><div className="value rv-overdue">{o.overdue}</div></div>
        <div className="card stat"><div className="label">Hållna {o.year}</div><div className="value rv-held">{o.heldThisYear} av {o.employees.length}</div></div>
        <div className={`card stat ${o.due.length ? 'warn' : ''}`}><div className="label">Mål att följa upp inom 30 dagar</div><div className="value rv-goals-due">{o.due.length}</div></div>
      </div>
      <table className="small">
        <thead><tr><th>Anställd</th><th>Senaste samtal</th><th>Nästa</th><th>Status</th></tr></thead>
        <tbody>{o.employees.map((e) => <tr key={e.id} className="rv-emp" data-name={e.name} data-status={e.status}><td>{e.name}</td><td>{e.lastHeld ?? '–'}</td><td>{e.planned ?? '–'}</td>
          <td><span className={`badge ${STATUS[e.status][1]}`}>{STATUS[e.status][0]}</span></td></tr>)}</tbody>
      </table>
      <form action={planAction.bind(null, id)} className="row card">
        <label>Anställd<select name="employee_id">{o.employees.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select></label>
        <label>Datum<input type="date" name="planned_on" defaultValue={t} required /></label>
        <div><button>Planera samtal</button></div>
      </form>
      <details className="card small"><summary>Frågemall för förberedelse</summary><ol>{REVIEW_QUESTIONS.map((q) => <li key={q}>{q}</li>)}</ol></details>
      {planned.map((e) => <section key={e.plannedId} className="card rv-planned" data-name={e.name}>
        <h2>Samtal med {e.name} ({e.planned})</h2>
        <form action={holdAction.bind(null, id, e.plannedId!)} className="stack">
          <label>Hållet<input type="date" name="held_on" defaultValue={t} max={t} required /></label>
          <label>Anteckningar<textarea name="notes" rows={4} maxLength={5000} /></label>
          {[1, 2, 3].map((i) => <div key={i} className="row"><label style={{ flex: 1 }}>Mål {i}<input name={`goal_${i}`} maxLength={300} /></label><label>Följs upp<input type="date" name={`due_${i}`} /></label></div>)}
          <div><button>Registrera samtalet</button></div>
        </form>
      </section>)}
      <h2>Mål</h2>
      {o.reviews.length === 0 ? <p className="muted small">Inga hållna samtal ännu.</p> : <ul className="small">{o.reviews.flatMap((r) => r.goals.map((g) => <li key={g.id} className="rv-goal" data-title={g.title} data-status={g.status}>
        <b>{g.title}</b> – {r.employee}{g.due_date ? `, följs upp ${g.due_date}` : ''} · {GOAL[g.status]}{g.note ? ` (${g.note})` : ''}
        {g.status === 'open' && <form action={followUpAction.bind(null, id, g.id)} className="row" style={{ display: 'inline-flex', gap: '.4rem', marginLeft: '.5rem' }}>
          <select name="status" aria-label="Utfall"><option value="met">Uppfyllt</option><option value="not_met">Inte uppfyllt</option></select>
          <input name="note" placeholder="Kommentar" maxLength={1000} aria-label="Kommentar" /><button className="secondary">Följ upp</button></form>}
      </li>))}</ul>}
    </div>
  );
}
