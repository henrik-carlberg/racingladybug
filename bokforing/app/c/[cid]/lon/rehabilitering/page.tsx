import { notFound } from 'next/navigation';
import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { overview } from '@/lib/services/rehab';
import { actionAction, closeAction, doneAction, startAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function Rehab({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const ctx = await requireCompany(cid, { perm: 'payroll' });
  if (ctx.role === 'auditor') notFound(); // hälsouppgifter behövs inte för revisionen
  const { company } = ctx;
  const o = await overview(company.id);
  const id = company.id;
  return (
    <div style={{ maxWidth: 1050 }}>
      <h1>Sjukfrånvaro och rehabilitering</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Sjukfrånvaro de senaste tolv månaderna ur frånvaroregistret. Signal vid upprepad korttidsfrånvaro (sex tillfällen på tolv månader) och vid lång sjukfrånvaro – en plan för återgång i arbete ska upprättas senast dag 30 om sjukskrivningen väntas pågå minst 60 dagar. Planen innehåller åtgärder med ansvarig och datum för uppföljning.</p>
      <div className="row">
        <div className={`card stat ${o.needsPlan ? 'warn' : ''}`}><div className="label">Behöver en plan</div><div className="value rh-needs">{o.needsPlan}</div></div>
        <div className={`card stat ${o.due.length ? 'warn' : ''}`}><div className="label">Åtgärder att följa upp</div><div className="value rh-due">{o.due.length}</div></div>
      </div>
      <table className="small">
        <thead><tr><th>Anställd</th><th className="num">Tillfällen 12 mån</th><th className="num">Sjukdagar 12 mån</th><th className="num">Pågående</th><th>Signal</th><th></th></tr></thead>
        <tbody>{o.rows.map((r) => <tr key={r.id} className="rh-row" data-name={r.name} data-needs={r.needsPlan ? '1' : '0'}>
          <td>{r.name}</td><td className="num">{r.occasions}</td><td className="num">{r.sickDays}</td><td className="num">{r.currentDays ? `${r.currentDays} dagar` : '–'}</td>
          <td>{[r.repeated && 'Upprepad korttidsfrånvaro', r.long && `Lång sjukfrånvaro${r.planDue ? ` – plan senast ${r.planDue}` : ''}`].filter(Boolean).join(' · ') || '–'}</td>
          <td>{r.plan ? <span className="badge">Plan pågår</span> : (r.repeated || r.long) && <form action={startAction.bind(null, id)} className="row" style={{ gap: '.3rem' }}><input type="hidden" name="employee_id" value={r.id} /><input name="reason" placeholder="Anledning" maxLength={1000} aria-label="Anledning" /><button className="secondary">Upprätta plan</button></form>}</td>
        </tr>)}</tbody>
      </table>
      {o.plans.map((p) => <section key={p.id} className="card rh-plan" data-name={p.employee} data-status={p.status}>
        <h2>{p.employee} – plan från {p.started_on}{p.status === 'closed' ? ' (avslutad)' : ''}</h2>
        {p.reason && <p className="small">{p.reason}</p>}
        <ul className="small">{p.actions.map((a) => <li key={a.id} className="rh-action" data-title={a.title} data-done={a.done_on ? '1' : '0'}>{a.done_on ? '✓' : '○'} {a.title}{a.owner ? ` – ${a.owner}` : ''}{a.due_date ? `, följs upp ${a.due_date}` : ''}
          {!a.done_on && p.status === 'open' && <form action={doneAction.bind(null, id, a.id)} style={{ display: 'inline', marginLeft: '.4rem' }}><button className="link">Klar</button></form>}</li>)}</ul>
        {p.status === 'open' && <>
          <form action={actionAction.bind(null, id, p.id)} className="row">
            <label style={{ flex: 1 }}>Åtgärd<input name="title" required maxLength={300} /></label><label>Ansvarig<input name="owner" maxLength={150} /></label><label>Följs upp<input type="date" name="due_date" /></label>
            <div><button>Lägg till åtgärd</button></div>
          </form>
          <form action={closeAction.bind(null, id, p.id)}><button className="link">Avsluta planen</button></form>
        </>}
      </section>)}
    </div>
  );
}
