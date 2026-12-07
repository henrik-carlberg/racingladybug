import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { overview } from '@/lib/services/contests';
import { contestAction, prizeAction, reportedAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function Contests({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const o = await overview(company.id);
  const id = company.id;
  return (
    <div style={{ maxWidth: 1150 }}>
      <h1>Tävlingar och priser</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Avgör slumpen vem som vinner är det ett lotteri. Ett kostnadsfritt lotteri i marknadsföring är tillåtet, men kräver deltagandet ett köp behövs licens från Spelinspektionen. Avgör skicklighet är det en tävling.
        Priser är skattepliktiga för vinnaren: till anställda är priset en förmån som ska med i lönen, och till andra privatpersoner redovisas priserna i arbetsgivardeklarationen när de under året uppgår till minst 1 000 kr.</p>
      {o.contests.map((c) => <div key={c.id} className="card ct-contest" data-name={c.name} data-status={c.status}>
        <h2>{c.name}</h2>
        <p className="small">{c.audienceLabel}, {c.starts_on} – {c.ends_on}. <span className={c.status === 'license' ? 'bad' : c.status === 'contest' ? 'good' : ''}>{c.statusLabel}</span></p>
        {c.prizes.length > 0 && <table className="small"><thead><tr><th>Vinnare</th><th>Pris</th><th className="num">Värde</th><th className="num">Årets priser</th><th></th></tr></thead>
          <tbody>{c.prizes.map((p) => <tr key={p.id} className="ct-prize" data-winner={p.winner}>
            <td>{p.winner}</td><td>{p.voucher_id ? <a href={`/c/${id}/verifikationer/${p.voucher_id}`}>{p.description}</a> : p.description}<div className="muted">{p.awarded_on}</div></td>
            <td className="num">{kr(p.value)}</td><td className="num">{kr(p.yearTotal)}</td>
            <td>{p.reported_on ? <span className="good ct-reported">Redovisat {p.reported_on}</span> : p.toReport ? <form action={reportedAction.bind(null, id, p.id)} className="row"><input type="date" name="reported_on" defaultValue={today()} aria-label="Redovisat" />
              <button className="secondary">{p.employee_id ? 'Med i lönen' : 'Redovisat i AGI'}</button></form> : <span className="muted">Under 1 000 kr</span>}</td></tr>)}</tbody></table>}
        <form action={prizeAction.bind(null, id, c.id)} className="row">
          {c.audience === 'employees' ? <select name="employee_id" aria-label="Anställd">{o.employees.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select>
            : <><input name="winner" placeholder="Vinnare" maxLength={200} aria-label="Vinnare" /><input name="pnr" placeholder="Personnummer" maxLength={13} aria-label="Personnummer" /></>}
          <input name="description" placeholder="Pris" maxLength={200} aria-label="Pris" required />
          <input name="value" placeholder="Marknadsvärde (kr)" inputMode="decimal" aria-label="Marknadsvärde" required style={{ maxWidth: '8rem' }} />
          <input type="date" name="awarded_on" defaultValue={today()} aria-label="Utdelat" />
          <label className="row small"><input type="checkbox" name="book" defaultChecked /> Bokför</label>
          <input name="bank_account" defaultValue="1930" inputMode="numeric" aria-label="Bankkonto" style={{ maxWidth: '4.5rem' }} />
          <button className="secondary">Lägg till pris</button>
        </form>
      </div>)}
      {!o.contests.length && <p className="muted">Inga tävlingar.</p>}
      <h2>Ny tävling</h2>
      <form action={contestAction.bind(null, id)} className="card">
        <div className="row">
          <label>Namn<input name="name" maxLength={200} required /></label>
          <label>Deltagare<select name="audience"><option value="customers">Kunder</option><option value="employees">Anställda</option><option value="public">Allmänheten</option></select></label>
          <label>Startar<input type="date" name="starts_on" defaultValue={today()} required /></label>
          <label>Slutar<input type="date" name="ends_on" required /></label>
        </div>
        <div className="row">
          <label className="row small"><input type="checkbox" name="skill" /> Skicklighet avgör vinnaren</label>
          <label className="row small"><input type="checkbox" name="purchase_required" /> Deltagande kräver köp</label>
        </div>
        <button>Lägg till</button>
      </form>
    </div>
  );
}
