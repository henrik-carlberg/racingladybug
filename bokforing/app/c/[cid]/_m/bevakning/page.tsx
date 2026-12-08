import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { overview } from '@/lib/services/security-guard';
import { EXPIRY_DAYS } from '@/lib/security-guard';
import { assignmentAction, guardAction, monthAction, subAction, toggleAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function Bevakning({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const o = await overview(company.id);
  const id = company.id, t = today();
  return (
    <div style={{ maxWidth: 1250 }}>
      <h1>Bevakning</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Bevakning faktureras per timme med OB-tillägg, larmutryckningar med fast avgift och larmövervakning per månad – allt med 25 % moms. Väktare måste vara godkända av länsstyrelsen:
        uppdrag kan inte registreras på en väktare vars godkännande har gått ut, och godkännanden som går ut inom {EXPIRY_DAYS} dagar markeras.</p>
      <h2>Väktare</h2>
      <form action={guardAction.bind(null, id)} className="row sg-guard">
        <input name="name" placeholder="Namn" maxLength={200} required aria-label="Namn" /><label className="small">Godkänd till <input type="date" name="expires_on" required aria-label="Godkänd till" /></label><button>Spara väktare</button>
      </form>
      {o.guards.length > 0 && <table><thead><tr><th>Väktare</th><th>Godkänd till</th></tr></thead>
        <tbody>{o.guards.map((g) => <tr key={g.id} className="sg-guard-row" data-name={g.name}><td>{g.name}</td><td>{g.expires_on}{g.expired ? <span className="bad sg-expired"> Utgånget</span> : g.expiring && <span className="bad sg-expiring"> Går ut snart</span>}</td></tr>)}</tbody></table>}
      <h2>Fakturera uppdrag</h2>
      <form action={assignmentAction.bind(null, id)} className="row sg-assign">
        <select name="guard_id" aria-label="Väktare">{o.guards.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</select>
        <input name="customer" placeholder="Kund" maxLength={200} required aria-label="Kund" />
        <select name="kind" aria-label="Typ"><option value="guarding">Bevakning per timme</option><option value="callout">Larmutryckning</option></select>
        <input name="hours" placeholder="Timmar" inputMode="decimal" aria-label="Timmar" style={{ maxWidth: '5rem' }} /><input name="ob_hours" placeholder="Varav OB" inputMode="decimal" aria-label="OB-timmar" style={{ maxWidth: '5rem' }} />
        <input name="rate" placeholder="Timpris" inputMode="decimal" aria-label="Timpris" style={{ maxWidth: '6rem' }} /><input name="ob_pct" placeholder="OB %" inputMode="numeric" defaultValue="50" aria-label="OB-tillägg" style={{ maxWidth: '4rem' }} />
        <input name="fee" placeholder="Utryckningsavgift" inputMode="decimal" aria-label="Utryckningsavgift" /><input type="date" name="day" defaultValue={t} aria-label="Datum" /><button>Fakturera</button>
      </form>
      {o.assignments.length > 0 && <table><thead><tr><th>Datum</th><th>Kund</th><th>Väktare</th><th>Typ</th><th className="num">Timmar</th><th className="num">Belopp</th></tr></thead>
        <tbody>{o.assignments.map((a) => <tr key={a.id} className="sg-row"><td>{a.day}</td><td>{a.customer}</td><td>{a.guard}</td><td>{a.kind === 'callout' ? 'Larmutryckning' : 'Bevakning'}</td>
          <td className="num">{a.kind === 'guarding' ? `${String(a.hours).replace('.', ',')}${a.ob_hours ? ` (OB ${String(a.ob_hours).replace('.', ',')})` : ''}` : '–'}</td><td className="num sg-net">{kr(a.net)}</td></tr>)}</tbody></table>}
      <h2>Larmövervakning</h2>
      <form action={subAction.bind(null, id)} className="row sg-sub">
        <input name="customer" placeholder="Kund" maxLength={200} required aria-label="Kund" /><input name="site" placeholder="Objekt" maxLength={200} required aria-label="Objekt" />
        <input name="monthly" placeholder="Månadsavgift exkl. moms" inputMode="decimal" required aria-label="Månadsavgift" /><label className="small">Start <input type="date" name="starts_on" defaultValue={t} aria-label="Startdatum" /></label><button>Spara abonnemang</button>
      </form>
      <form action={monthAction.bind(null, id)} className="row sg-month" style={{ marginTop: '1rem' }}>
        <input type="month" name="month" defaultValue={t.slice(0, 7)} aria-label="Månad" /><button className="secondary">Fakturera månaden</button>
      </form>
      {o.subs.length > 0 && <table><thead><tr><th>Kund</th><th>Objekt</th><th className="num">Per månad</th><th>Senast fakturerad</th><th></th></tr></thead>
        <tbody>{o.subs.map((s) => <tr key={s.id} className="sg-sub-row"><td>{s.customer}</td><td>{s.site}</td><td className="num">{kr(s.monthly)}</td><td className="sg-last">{s.last ?? '–'}</td>
          <td><form action={toggleAction.bind(null, id, s.id)}><button className="secondary">{s.active ? 'Pausa' : 'Aktivera'}</button></form></td></tr>)}</tbody></table>}
    </div>
  );
}
