import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { overview } from '@/lib/services/wellness';
import { benefitAction, paymentAction, settingsAction } from './actions';

export const dynamic = 'force-dynamic';

const STATE = { ok: 'Inom gränsen', near: 'Nära taket', policy: 'Över bolagets tak', over: 'Över 5 000 kr – förmån' } as const;

export default async function Wellness({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const sp = await searchParams;
  const { company } = await requireCompany(cid, { perm: 'payroll' });
  const now = new Date().getFullYear();
  const y0 = Number(sp.year);
  const year = Number.isInteger(y0) && y0 >= 2000 && y0 <= now ? y0 : now;
  const o = await overview(company.id, year);
  const id = company.id;
  return (
    <div style={{ maxWidth: 1050 }}>
      <h1>Friskvårdsbidrag {year}</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Friskvårdsbidrag är skattefritt upp till 5 000 kr per anställd och år om det erbjuds hela personalen och avser enklare motion och friskvård. Överstiger bidraget gränsen blir <strong>hela</strong> beloppet en skattepliktig förmån.
        Utlägg i utläggsmodulen på konto 7690 med friskvård i beskrivningen (t.ex. gym, massage) räknas in automatiskt.</p>
      <p className="small">År: {[now - 1, now].map((y) => <a key={y} href={`?year=${y}`} style={{ marginRight: '.5rem' }}>{y}</a>)}</p>
      <table className="small"><thead><tr><th>Anställd</th><th className="num">Registrerat</th><th className="num">Via utlägg</th><th className="num">Totalt</th><th className="num">Kvar</th><th>Status</th><th>Förmån</th></tr></thead>
        <tbody>{o.rows.map((r) => <tr key={r.id} className="wf-row" data-name={r.name} data-state={r.state}><td>{r.name}</td><td className="num">{kr(r.manual)}</td><td className="num">{kr(r.claims)}</td>
          <td className="num wf-total">{kr(r.total)}</td><td className="num">{kr(r.remaining)}</td><td className={r.state === 'ok' ? '' : 'warn'}>{STATE[r.state]}</td>
          <td>{r.state === 'over' && (r.toAdd > 0 ? (o.runs.length ? <form action={benefitAction.bind(null, id, year, r.id)} className="row">
            <select name="run_id" aria-label="Lönekörning">{o.runs.map((x) => <option key={x.id} value={x.id}>{x.period}</option>)}</select><button className="secondary">Lägg {kr(r.toAdd)} som förmån</button></form>
            : <span className="muted">Skapa en lönekörning för att lägga förmånen ({kr(r.toAdd)})</span>) : <span className="wf-onpayroll">Lagd på lönen ({kr(r.onPayroll)})</span>)}</td></tr>)}
          {!o.rows.length && <tr><td colSpan={7} className="muted">Inga anställda.</td></tr>}</tbody></table>
      <h2>Registrera utbetalt bidrag</h2>
      <form action={paymentAction.bind(null, id, year)} className="row card">
        <label>Anställd<select name="employee_id" required>{o.rows.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></label>
        <label>Datum<input type="date" name="paid_on" defaultValue={today()} required /></label>
        <label>Belopp (kr)<input name="amount" inputMode="decimal" required /></label>
        <label>Aktivitet<input name="description" maxLength={300} placeholder="T.ex. Årskort gym" /></label>
        <div><button>Registrera bidrag</button></div>
      </form>
      <h2>Regler</h2>
      <form action={settingsAction.bind(null, id, year)} className="row card">
        <label>Tak per anställd och år (kr)<input name="yearly_limit" defaultValue={String(o.settings.yearly_limit / 100)} inputMode="decimal" /></label>
        <label style={{ flex: 1 }}>Godkända aktiviteter<input name="activities" defaultValue={o.settings.activities} maxLength={1000} /></label>
        <div><button>Spara regler</button></div>
      </form>
      {o.payments.length > 0 && <><h2>Registrerade bidrag</h2><ul className="small">{o.payments.map((p) => <li key={p.id}>{p.paid_on} {p.employee}: {kr(p.amount)} kr{p.description ? ` – ${p.description}` : ''}</li>)}</ul></>}
    </div>
  );
}
