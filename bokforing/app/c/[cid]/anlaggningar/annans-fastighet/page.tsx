import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { overview } from '@/lib/services/leasehold';
import { endAction, leaseAction, registerAction } from './actions';

export const dynamic = 'force-dynamic';

const STATE: Record<string, { text: string; cls: string }> = {
  ok: { text: 'Enligt plan', cls: '' }, ends_soon: { text: 'Avtalet löper ut inom sex månader', cls: 'warn' },
  ended: { text: 'Avtalet har löpt ut – utrangera resten', cls: 'bad' }, mismatch: { text: 'Planen går längre än hyresavtalet', cls: 'bad' },
};

export default async function Leasehold({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const o = await overview(company.id);
  const id = company.id;
  return (
    <div style={{ maxWidth: 1150 }}>
      <h1>Förbättringsutgifter på annans fastighet</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Ombyggnad och anpassning av en hyrd lokal bokförs som tillgång på konto {o.account.asset} och skrivs av ({o.account.dep}) över nyttjandeperioden – men aldrig längre än hyresavtalet löper.
        Förlängs eller sägs avtalet upp räknas avskrivningstiden om. Avskrivningarna bokförs tillsammans med övriga anläggningar i <a href={`/c/${id}/anlaggningar`}>anläggningsregistret</a>.</p>
      <div className="row">
        <div className="card stat"><div className="label">Bokfört värde</div><div className="value lh-book">{kr(o.bookValue)}</div></div>
        <div className={`card stat ${o.attention ? 'warn' : ''}`}><div className="label">Att se över</div><div className="value lh-attention">{o.attention}</div></div>
      </div>
      <table className="small"><thead><tr><th>Lokal</th><th>Utgift</th><th className="num">Anskaffning</th><th className="num">Avskrivet</th><th className="num">Bokfört värde</th><th>Avskrivning</th><th>Hyresavtal</th><th>Status</th></tr></thead>
        <tbody>{o.rows.map((r) => <tr key={r.id} className="lh-row" data-name={r.name} data-state={r.state}>
          <td>{r.premises}{r.landlord ? <div className="muted">{r.landlord}</div> : null}</td><td>{r.name}</td>
          <td className="num">{kr(r.cost)}</td><td className="num">{kr(r.booked)}</td><td className="num lh-value">{kr(r.bookValue)}</td>
          <td><span className="lh-life">{r.life_months}</span> mån från {r.dep_start.slice(0, 7)}<div className="muted">{kr(r.monthly)}/mån</div></td>
          <td>{r.status === 'active' ? <form action={leaseAction.bind(null, id, r.id)} className="row"><input type="date" name="lease_end" defaultValue={r.lease_end} aria-label="Hyresavtalet löper till" /><button className="secondary">Ändra</button></form> : r.lease_end}</td>
          <td>{r.status !== 'active' ? <span className="muted">Utrangerad</span> : <><span className={`lh-state ${STATE[r.state].cls}`}>{STATE[r.state].text}</span>
            {(r.state === 'ended' || r.state === 'ends_soon') && <form action={endAction.bind(null, id, r.id)} className="row"><input type="date" name="date" defaultValue={today()} aria-label="Datum" /><button className="secondary">Utrangera resten</button></form>}</>}</td></tr>)}
          {!o.rows.length && <tr><td colSpan={8} className="muted">Inga hyresgästanpassningar registrerade.</td></tr>}</tbody></table>
      <h2>Registrera hyresgästanpassning</h2>
      <form action={registerAction.bind(null, id)} className="card">
        <div className="row">
          <label>Benämning<input name="name" maxLength={200} required placeholder="T.ex. Ombyggnad kontor" /></label>
          <label>Lokal<input name="premises" maxLength={200} required /></label>
          <label>Hyresvärd<input name="landlord" maxLength={200} /></label>
        </div>
        <div className="row">
          <label>Utgift exkl. moms (kr)<input name="cost" inputMode="decimal" required /></label>
          <label>Färdigställd<input type="date" name="acquired_on" defaultValue={today()} required /></label>
          <label>Hyresavtalet löper till<input type="date" name="lease_end" required /></label>
          <label>Nyttjandeperiod (mån)<input name="planned_months" inputMode="numeric" defaultValue={o.account.life} style={{ maxWidth: '6rem' }} /></label>
        </div>
        <p className="small muted">Själva utgiften bokför du som vanligt på leverantörsfakturan mot konto {o.account.asset}.</p>
        <button>Registrera</button>
      </form>
    </div>
  );
}
