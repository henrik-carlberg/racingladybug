import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { addDays, kr, today } from '@/lib/format';
import { overview } from '@/lib/services/arts-school';
import { SIBLING_PCT } from '@/lib/arts-school';
import { enrollAction, payAction, recognizeAction, termAction, ticketAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function Kulturskola({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const o = await overview(company.id);
  const id = company.id, t = today();
  return (
    <div style={{ maxWidth: 1250 }}>
      <h1>Dans- och musikskola</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Terminsavgifter har 25 % moms, bokförs som förutbetalda intäkter när de betalas och intäktsförs månadsvis över terminen. Syskonrabatten är {SIBLING_PCT} %.
        Biljetter till uppvisningar och konserter har 6 % moms. Obetalda anmälningar markeras när terminen har börjat.</p>
      <form action={termAction.bind(null, id)} className="row as-term">
        <input name="name" placeholder="Termin, t.ex. VT 2027" maxLength={100} required aria-label="Termin" />
        <input type="date" name="starts_on" defaultValue={t} aria-label="Start" /><input type="date" name="ends_on" defaultValue={addDays(t, 120)} aria-label="Slut" /><button className="secondary">Lägg till termin</button>
      </form>
      {o.terms.map((tm) => <div key={tm.id} className="card as-t" data-term={tm.name} style={{ marginBottom: '1rem' }}>
        <h3>{tm.name} <span className="muted small">{tm.starts_on} – {tm.ends_on} · {tm.months} månader · förutbetalt kvar <span className="as-deferred">{kr(tm.deferred)}</span> kr</span></h3>
        {tm.next && <form action={recognizeAction.bind(null, id, tm.id)} className="as-recognize"><button className="secondary">Intäktsför {tm.next}</button></form>}
        {tm.enrollments.length > 0 && <table><thead><tr><th>Elev</th><th>Kurs</th><th className="num">Avgift</th><th></th></tr></thead>
          <tbody>{tm.enrollments.map((e) => <tr key={e.id} className="as-erow" data-student={e.student}>
            <td>{e.student}{e.sibling && <span className="muted small"> syskonrabatt</span>}</td><td>{e.course}</td><td className="num">{kr(e.fee)}</td>
            <td>{e.paid_on ? <span className="good small">Betald {e.paid_on}</span> : <>{e.unpaid && <span className="bad as-unpaid">Obetald </span>}
              <form action={payAction.bind(null, id, e.id)} className="row as-pay" style={{ display: 'inline-flex' }}><input name="bank_account" defaultValue="1930" inputMode="numeric" aria-label="Bankkonto" style={{ maxWidth: '5rem' }} />
                <input type="hidden" name="date" value={t} /><button className="secondary">Betald</button></form></>}</td>
          </tr>)}</tbody></table>}
        <form action={enrollAction.bind(null, id, tm.id)} className="row as-enroll">
          <input name="student" placeholder="Elev" maxLength={200} required aria-label="Elev" /><input name="course" placeholder="Kurs" maxLength={200} required aria-label="Kurs" />
          <input name="fee" placeholder="Terminsavgift inkl. moms" inputMode="decimal" required aria-label="Avgift" /><label className="small"><input type="checkbox" name="sibling" /> Syskon</label><button className="secondary">Anmäl</button>
        </form>
      </div>)}
      <h2>Biljetter</h2>
      <form action={ticketAction.bind(null, id)} className="row as-ticket">
        <input name="event" placeholder="Föreställning" maxLength={200} required aria-label="Föreställning" /><input name="gross" placeholder="Intäkt inkl. moms" inputMode="decimal" required aria-label="Intäkt" />
        <input type="date" name="day" defaultValue={t} aria-label="Datum" /><input name="bank_account" defaultValue="1930" inputMode="numeric" aria-label="Bankkonto" style={{ maxWidth: '5rem' }} /><button>Bokför biljetter</button>
      </form>
      {o.tickets.length > 0 && <table><tbody>{o.tickets.map((x) => <tr key={x.id}><td>{x.day}</td><td>{x.event}</td><td className="num">{kr(x.gross)}</td></tr>)}</tbody></table>}
    </div>
  );
}
