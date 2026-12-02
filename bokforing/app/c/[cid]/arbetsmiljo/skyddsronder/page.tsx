import Link from 'next/link';
import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { today } from '@/lib/format';
import { ROUND_CHECKLIST } from '@/lib/safety-rounds';
import { overview } from '@/lib/services/safety-rounds';
import { completeAction, roundAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function SafetyRounds({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'payroll' });
  const o = await overview(company.id);
  const id = company.id, t = today();
  return (
    <div style={{ maxWidth: 1050 }}>
      <h1>Skyddsronder</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Planerade ronder per område med checklista. Varje brist blir en åtgärd i <Link href={`/c/${id}/arbetsmiljo`}>handlingsplanen</Link> med ansvarig och datum. Försenade ronder och åtgärder syns på att göra-listan.</p>
      <div className="row">
        <div className={`card stat ${o.overdue ? 'warn' : ''}`}><div className="label">Försenade ronder</div><div className="value sr-overdue">{o.overdue}</div></div>
        <div className={`card stat ${o.overdueActions ? 'warn' : ''}`}><div className="label">Försenade åtgärder</div><div className="value sr-actions">{o.overdueActions}</div></div>
        <div className="card stat"><div className="label">Genomförda {o.year}</div><div className="value sr-held">{o.heldThisYear}</div></div>
      </div>
      <form action={roundAction.bind(null, id)} className="row card">
        <label>Område<input name="area" required maxLength={150} placeholder="T.ex. Lager" /></label>
        <label>Intervall (månader)<input name="frequency_months" type="number" min={1} max={60} defaultValue={12} /></label>
        <label>Första rond<input type="date" name="next_due" defaultValue={t} /></label>
        <div><button>Planera rond</button></div>
      </form>
      {o.rounds.map((r) => <section key={r.id} className="card sr-round" data-area={r.area} data-overdue={r.overdue ? '1' : '0'}>
        <h2>{r.area} <span className="small muted">var {r.frequency_months}:e månad · nästa {r.next_due}{r.last_done ? ` · senast ${r.last_done} (${r.last_findings} brister)` : ''}</span></h2>
        <details><summary>Registrera genomförd rond</summary>
          <form action={completeAction.bind(null, id, r.id)} className="stack">
            <label>Datum<input type="date" name="done_on" defaultValue={t} max={t} /></label>
            <table className="small"><thead><tr><th>Punkt</th><th>Status</th><th>Brist</th><th>Åtgärd</th><th>Ansvarig</th><th>Klart senast</th></tr></thead>
              <tbody>{ROUND_CHECKLIST.map((c) => <tr key={c.key} className="sr-item" data-key={c.key}><td>{c.label}</td>
                <td><select name={`ok_${c.key}`} aria-label="Status"><option value="ok">I ordning</option><option value="fault">Brist</option></select></td>
                <td><input name={`comment_${c.key}`} maxLength={500} aria-label="Brist" /></td><td><input name={`measure_${c.key}`} maxLength={500} aria-label="Åtgärd" /></td>
                <td><input name={`owner_${c.key}`} maxLength={150} aria-label="Ansvarig" /></td><td><input type="date" name={`due_${c.key}`} aria-label="Klart senast" /></td></tr>)}</tbody></table>
            <label>Anteckningar<textarea name="notes" rows={2} maxLength={2000} /></label>
            <div><button>Registrera ronden</button></div>
          </form>
        </details>
      </section>)}
      {o.runs.length > 0 && <><h2>Senaste ronder</h2><ul className="small">{o.runs.map((x) => <li key={x.id} className="sr-run" data-area={x.area}>{x.done_on} {x.area}: {x.findings} brister{x.notes ? ` – ${x.notes}` : ''}</li>)}</ul></>}
    </div>
  );
}
