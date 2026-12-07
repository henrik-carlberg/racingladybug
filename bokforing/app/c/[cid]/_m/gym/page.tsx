import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { overview } from '@/lib/services/gym';
import { cancelAction, membershipAction, pauseAction, ptAction, ptUseAction, recognizeAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function Gym({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const o = await overview(company.id);
  const id = company.id, t = today();
  const bank = <input name="bank_account" defaultValue="1930" inputMode="numeric" aria-label="Bankkonto" style={{ maxWidth: '5rem' }} />;
  return (
    <div style={{ maxWidth: 1250 }}>
      <h1>Gym och träningscenter</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Gymkort ger tillträde till en anläggning för idrottsutövning och har 6 % moms. Personlig träning som säljs separat har 25 %. Kort betalas i förskott:
        momsen redovisas vid betalningen och resten är en skuld till medlemmen som intäktsförs månad för månad. Uppehåll skjuter fram de återstående månaderna. Vid uppsägning behålls pågående månad och resten betalas tillbaka med moms.</p>
      <div className="row small"><span>Förskott gymkort <b className="gy-deferred">{kr(o.deferred)}</b> kr</span><span>Förskott PT <b className="gy-pt-deferred">{kr(o.ptDeferred)}</b> kr</span></div>
      <h2>Medlemskort</h2>
      <table className="small"><thead><tr><th>Medlem</th><th>Period</th><th className="num">Pris</th><th>Kvar</th><th></th></tr></thead>
        <tbody>{o.members.map((m) => <tr key={m.id} className="gy-member" data-member={m.member} data-expiring={m.expiring ? '1' : '0'}>
          <td><b>{m.member}</b>{m.paused_months ? <span className="muted"> uppehåll {m.paused_months} mån</span> : null}</td>
          <td>{m.start_on} – <span className="gy-end">{m.end_on}</span>{m.expiring ? <span className="bad"> Går snart ut</span> : null}</td>
          <td className="num">{kr(m.price)}</td>
          <td><span className="gy-left">{m.left}</span> av {m.months} mån{m.cancelled_on ? <span className="muted"> · uppsagt {m.cancelled_on}</span> : null}</td>
          <td>{m.active && <div className="row">
            {m.due > 0 && <form action={recognizeAction.bind(null, id, m.id)}><input type="hidden" name="date" value={t} /><button className="secondary">Intäktsför {m.due} mån</button></form>}
            <form action={pauseAction.bind(null, id, m.id)} className="row"><select name="months" aria-label="Uppehåll"><option value="1">1 mån</option><option value="2">2 mån</option><option value="3">3 mån</option></select><button className="secondary">Uppehåll</button></form>
            {m.due === 0 && <form action={cancelAction.bind(null, id, m.id)} className="row"><input type="hidden" name="date" value={t} />{bank}<button className="secondary">Säg upp</button></form>}
          </div>}</td></tr>)}
          {!o.members.length && <tr><td colSpan={5} className="muted">Inga medlemskort.</td></tr>}</tbody></table>
      <form action={membershipAction.bind(null, id)} className="row">
        <input name="member" placeholder="Medlem" maxLength={200} required aria-label="Medlem" />
        <input name="months" placeholder="Månader" defaultValue="12" inputMode="numeric" required aria-label="Antal månader" style={{ maxWidth: '5rem' }} />
        <input type="date" name="start_on" defaultValue={t} aria-label="Startdatum" />
        <input name="price" placeholder="Pris inkl. moms (kr)" inputMode="decimal" required aria-label="Pris" />
        {bank}<button>Sälj gymkort</button>
      </form>
      <h2>PT-klippkort</h2>
      <table className="small"><thead><tr><th>Kund</th><th>Köpt</th><th className="num">Pris</th><th>Pass</th><th></th></tr></thead>
        <tbody>{o.pts.map((p) => <tr key={p.id} className="gy-pt" data-member={p.member}><td>{p.member}</td><td>{p.sold_on}</td><td className="num">{kr(p.price)}</td>
          <td><span className="gy-used">{p.used}</span> av {p.sessions}</td>
          <td>{p.used < p.sessions && <form action={ptUseAction.bind(null, id, p.id)} className="row"><input name="count" defaultValue="1" inputMode="numeric" aria-label="Antal pass" style={{ maxWidth: '4rem' }} /><input type="hidden" name="date" value={t} /><button className="secondary">Registrera pass</button></form>}</td></tr>)}
          {!o.pts.length && <tr><td colSpan={5} className="muted">Inga klippkort.</td></tr>}</tbody></table>
      <form action={ptAction.bind(null, id)} className="row">
        <input name="member" placeholder="Kund" maxLength={200} required aria-label="Kund" />
        <input name="sessions" placeholder="Pass" defaultValue="10" inputMode="numeric" required aria-label="Antal pass" style={{ maxWidth: '5rem' }} />
        <input name="price" placeholder="Pris inkl. moms (kr)" inputMode="decimal" required aria-label="Pris" />
        <input type="date" name="date" defaultValue={t} aria-label="Datum" />
        {bank}<button className="secondary">Sälj PT-klippkort</button>
      </form>
    </div>
  );
}
