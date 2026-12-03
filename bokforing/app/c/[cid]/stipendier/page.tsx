import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { overview } from '@/lib/services/scholarships';
import { awardAction, fundAction, reportedAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function Scholarships({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const o = await overview(company.id);
  const id = company.id;
  return (
    <div style={{ maxWidth: 1150 }}>
      <h1>Stipendier</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Stipendier för mottagarens utbildning är skattefria, och det är även engångsstipendier som inte är periodiska. Periodiskt utbetalda stipendier som inte avser utbildning är skattepliktiga.
        Ett stipendium som är motprestation för arbete, eller som betalas av arbetsgivaren till en anställd, är lön. Skattepliktiga stipendier redovisas i arbetsgivardeklarationen. Varje utdelning ska beslutas av styrelsen och rymmas inom fondens ändamål.</p>
      <h2>Fonder</h2>
      <table className="small"><thead><tr><th>Fond</th><th>Ändamål</th><th className="num">Medel</th><th className="num">Utdelat</th><th className="num">Kvar</th></tr></thead>
        <tbody>{o.funds.map((f) => <tr key={f.id} className="st-fund" data-name={f.name}><td>{f.name}</td><td>{f.purpose}</td><td className="num">{kr(f.capital)}</td><td className="num">{kr(f.used)}</td><td className="num st-left">{kr(f.left)}</td></tr>)}
          {!o.funds.length && <tr><td colSpan={5} className="muted">Inga fonder.</td></tr>}</tbody></table>
      <form action={fundAction.bind(null, id)} className="row">
        <input name="name" placeholder="Fond" maxLength={200} required aria-label="Fond" />
        <input name="purpose" placeholder="Ändamål" maxLength={1000} required aria-label="Ändamål" style={{ minWidth: '20rem' }} />
        <input name="capital" placeholder="Disponibla medel (kr)" inputMode="decimal" required aria-label="Disponibla medel" />
        <button className="secondary">Lägg till fond</button>
      </form>
      {o.funds.length > 0 && <><h2>Nytt stipendium</h2>
        <form action={awardAction.bind(null, id)} className="card">
          <div className="row">
            <select name="fund_id" aria-label="Fond">{o.funds.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</select>
            <label>Mottagare<input name="recipient" maxLength={200} required /></label>
            <label>Personnummer<input name="pnr" maxLength={13} /></label>
            <label>Belopp (kr)<input name="amount" inputMode="decimal" required /></label>
            <label>Beslutat<input type="date" name="decided_on" defaultValue={today()} required /></label>
            <label>Protokoll<input name="minutes_ref" maxLength={100} required placeholder="Styrelseprotokoll §" /></label>
          </div>
          <div className="row">
            <label className="row small"><input type="checkbox" name="within_purpose" /> Inom fondens ändamål</label>
            <label className="row small"><input type="checkbox" name="for_education" /> För mottagarens utbildning</label>
            <label className="row small"><input type="checkbox" name="periodic" /> Betalas ut periodiskt</label>
            <label className="row small"><input type="checkbox" name="counter_performance" /> Motprestation för arbete</label>
            <label className="row small"><input type="checkbox" name="from_employer" /> Från mottagarens arbetsgivare</label>
          </div>
          <div className="row">
            <label className="row small"><input type="checkbox" name="book" defaultChecked /> Bokför utbetalningen</label>
            <label className="small">Bankkonto<input name="bank_account" defaultValue="1930" inputMode="numeric" style={{ maxWidth: '5rem' }} /></label>
            <button>Besluta stipendium</button>
          </div>
        </form></>}
      {o.awards.length > 0 && <><h2>Utdelade stipendier</h2>
        <table className="small"><thead><tr><th>Beslutat</th><th>Mottagare</th><th>Fond</th><th className="num">Belopp</th><th>Skatt</th><th></th></tr></thead>
          <tbody>{o.awards.map((a) => <tr key={a.id} className="st-award" data-recipient={a.recipient} data-verdict={a.verdict}>
            <td>{a.voucher_id ? <a href={`/c/${id}/verifikationer/${a.voucher_id}`}>{a.decided_on}</a> : a.decided_on}<div className="muted">{a.minutes_ref}</div></td><td>{a.recipient}</td><td>{a.fund}</td><td className="num">{kr(a.amount)}</td>
            <td className={a.verdict === 'tax_free' ? 'good' : 'bad'}>{a.label}</td>
            <td>{a.reported_on ? <span className="good st-reported">Redovisat {a.reported_on}</span> : a.toReport ? <form action={reportedAction.bind(null, id, a.id)} className="row"><input type="date" name="reported_on" defaultValue={today()} aria-label="Redovisat" /><button className="secondary">Redovisat i AGI</button></form> : ''}</td></tr>)}</tbody></table></>}
    </div>
  );
}
