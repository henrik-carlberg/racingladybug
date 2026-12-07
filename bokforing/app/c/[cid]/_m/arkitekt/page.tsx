import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { overview } from '@/lib/services/architect';
import { PHASES } from '@/lib/architect';
import { assignmentAction, changeAction, finishAction, hoursAction, invoiceAction, phaseAction, recognizeAction } from './actions';

export const dynamic = 'force-dynamic';
const h = (v: number) => String(v).replace('.', ',');

export default async function Arkitekt({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const o = await overview(company.id);
  const id = company.id, t = today();
  return (
    <div style={{ maxWidth: 1250 }}>
      <h1>Arkitektkontor</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Ett uppdrag delas i faser – skiss, systemhandling, bygghandling och byggskede – med fast arvode eller löpande räkning. Fasta faser intäktsförs efter färdiggrad
        (rapporterade timmar mot timbudget) och fakturor på dem minskar pågående uppdrag. ÄTA höjer arvodet. Faser över timbudgeten markeras.</p>
      <h2>Avräkning</h2>
      <form action={recognizeAction.bind(null, id)} className="row ar-recognize">
        <input type="date" name="date" defaultValue={t} aria-label="Datum" />
        <button>Avräkna fasta faser</button>
        <span className="small">Att avräkna nu: <strong className="ar-pending">{kr(o.pending)}</strong> kr{o.lastRecognition && ` · senast ${o.lastRecognition}`}</span>
      </form>
      <h2>Nytt uppdrag</h2>
      <form action={assignmentAction.bind(null, id)} className="row ar-new">
        <input name="client" placeholder="Beställare" maxLength={200} required aria-label="Beställare" />
        <input name="name" placeholder="Uppdrag" maxLength={200} required aria-label="Uppdrag" />
        <button>Skapa uppdrag</button>
      </form>
      {o.assignments.map((a) => <div key={a.id} className="card ar-assignment" data-name={a.name} style={{ marginBottom: '1rem' }}>
        <h3>{a.name} <span className="muted small">{a.client}</span></h3>
        <form action={phaseAction.bind(null, id, a.id)} className="row ar-phase-new">
          <select name="phase" aria-label="Fas">{Object.entries(PHASES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
          <select name="pricing" defaultValue="fixed" aria-label="Prissättning"><option value="fixed">Fast arvode</option><option value="hourly">Löpande räkning</option></select>
          <input name="fee" placeholder="Arvode exkl. moms (kr)" inputMode="decimal" aria-label="Arvode" />
          <input name="rate" placeholder="Timpris exkl. moms (kr)" inputMode="decimal" aria-label="Timpris" />
          <input name="budget_hours" placeholder="Timbudget" inputMode="decimal" aria-label="Timbudget" style={{ maxWidth: '7rem' }} />
          <button className="secondary">Lägg till fas</button>
        </form>
        {a.phases.map((p) => <div key={p.id} className="ar-phase" data-phase={p.phase} style={{ borderTop: '1px solid var(--border)', paddingTop: '.5rem', marginTop: '.5rem' }}>
          <p className="small"><strong>{PHASES[p.phase]}</strong> · {p.fixed ? `fast arvode ${kr(p.fee)} kr${p.changes ? ` + ÄTA ${kr(p.changes)} kr` : ''}` : `löpande ${kr(p.rate)} kr/tim`}
            {' '}· timmar <span className="ar-hours">{h(p.hours)}</span>{p.budget_hours > 0 && ` av ${h(p.budget_hours)}`}
            {p.fixed && <> · färdiggrad {h(p.permille / 10)} % · intäktsfört {kr(p.recognized)} · fakturerat {kr(p.invoiced)}</>}
            {!p.fixed && p.open > 0 && ` · ofakturerat ${h(p.open)} tim`}
            {p.over && <span className="bad"> Över timbudget</span>}{p.done && <span className="good"> Avslutad</span>}</p>
          {!p.done && <form action={hoursAction.bind(null, id, p.id)} className="row ar-hours-form">
            <input name="person" placeholder="Medarbetare" maxLength={100} required aria-label="Medarbetare" />
            <input name="hours" placeholder="Timmar" inputMode="decimal" required aria-label="Timmar" style={{ maxWidth: '6rem' }} />
            <input type="date" name="day" defaultValue={t} aria-label="Datum" /><button className="secondary">Rapportera tid</button>
          </form>}
          {p.fixed && !p.done && <form action={changeAction.bind(null, id, p.id)} className="row ar-change">
            <input name="description" placeholder="ÄTA" maxLength={200} required aria-label="ÄTA" />
            <input name="amount" placeholder="Belopp exkl. moms (kr)" inputMode="decimal" required aria-label="ÄTA-belopp" />
            <input type="date" name="day" defaultValue={t} aria-label="Datum" /><button className="secondary">Lägg till ÄTA</button>
          </form>}
          <form action={invoiceAction.bind(null, id, p.id)} className="row ar-invoice">
            {p.fixed && <input name="net" placeholder={`Belopp exkl. moms (högst ${kr(p.left)} kr)`} inputMode="decimal" required aria-label="Fakturabelopp" />}
            <input type="hidden" name="date" value={t} /><button className="secondary">{p.fixed ? 'Fakturera del av arvodet' : 'Fakturera timmar'}</button>
          </form>
          {!p.done && <form action={finishAction.bind(null, id, p.id)}><button className="secondary">Avsluta fas</button></form>}
        </div>)}
      </div>)}
      {!o.assignments.length && <p className="muted">Inga uppdrag.</p>}
    </div>
  );
}
