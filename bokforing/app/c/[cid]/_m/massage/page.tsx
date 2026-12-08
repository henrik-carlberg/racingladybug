import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { overview } from '@/lib/services/massage';
import { TREATMENTS } from '@/lib/massage';
import { cardAction, clipAction, expireAction, settleAction, treatAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function Massage({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const o = await overview(company.id);
  const id = company.id, t = today();
  const bank = <input name="bank_account" defaultValue="1930" inputMode="numeric" aria-label="Bankkonto" style={{ maxWidth: '5rem' }} />;
  const treatment = <select name="treatment" aria-label="Behandling">{Object.entries(TREATMENTS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select>;
  const portal = <input name="portal" placeholder="Friskvårdsportal (valfritt)" maxLength={100} aria-label="Friskvårdsportal" list="ms-portals" />;
  return (
    <div style={{ maxWidth: 1300 }}>
      <h1>Massage och friskvård</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Behandlingar säljs med 25 % moms. Betalning via friskvårdsportal bokförs som fordran på portalen tills den betalar ut, med portalens avgift som kostnad. Bara behandlingar som räknas som skattefri friskvård kan betalas via portal.
        Klippkort är förskott som intäktsförs per klipp; outnyttjade klipp intäktsförs när kortet går ut efter 12 månader.</p>
      <datalist id="ms-portals">{o.open.map((p) => <option key={p.portal} value={p.portal} />)}</datalist>
      <h2>Behandling</h2>
      <form action={treatAction.bind(null, id)} className="row ms-treat">
        <input name="customer" placeholder="Kund" maxLength={200} required aria-label="Kund" />{treatment}<input name="gross" placeholder="Pris inkl. moms" inputMode="decimal" required aria-label="Pris" />
        {portal}<input type="date" name="day" defaultValue={t} aria-label="Datum" />{bank}<button>Bokför</button>
      </form>
      {o.treatments.length > 0 && <table className="small"><thead><tr><th>Datum</th><th>Kund</th><th>Behandling</th><th>Betalning</th><th className="num">Belopp</th></tr></thead>
        <tbody>{o.treatments.map((x) => <tr key={x.id} className="ms-treat-row"><td>{x.day}</td><td>{x.customer}</td><td>{TREATMENTS[x.treatment].label}</td><td>{x.portal ?? 'Direkt'}</td><td className="num">{kr(x.gross)}</td></tr>)}</tbody></table>}
      <h2>Klippkort</h2>
      <form action={cardAction.bind(null, id)} className="row ms-card">
        <input name="customer" placeholder="Kund" maxLength={200} required aria-label="Kund" />{treatment}<input name="clips" placeholder="Klipp" inputMode="numeric" required aria-label="Antal klipp" style={{ maxWidth: '5rem' }} />
        <input name="gross" placeholder="Pris inkl. moms" inputMode="decimal" required aria-label="Pris" />{portal}<label className="small">Såld <input type="date" name="sold_on" defaultValue={t} aria-label="Såld" /></label>{bank}<button>Bokför</button>
      </form>
      {o.cards.length > 0 && <table><thead><tr><th>Kund</th><th>Behandling</th><th>Såld</th><th>Går ut</th><th className="num">Klipp</th><th className="num">Netto</th><th className="num">Intäktsfört</th><th></th></tr></thead>
        <tbody>{o.cards.map((c) => <tr key={c.id} className="ms-card-row" data-customer={c.customer} data-overdue={c.overdue ? '1' : '0'}><td>{c.customer}</td><td>{TREATMENTS[c.treatment].label}</td><td>{c.sold_on}</td>
          <td>{c.expired_on ? `Utgånget ${c.expired_on}` : c.expires}</td><td className="num ms-used">{c.used} / {c.clips}</td><td className="num">{kr(c.net)}</td><td className="num ms-recognized">{kr(c.recognized)}</td>
          <td>{!c.expired_on && c.used < c.clips && (c.overdue
            ? <form action={expireAction.bind(null, id, c.id)} className="ms-expire"><button className="small">Avsluta utgånget kort</button></form>
            : <form action={clipAction.bind(null, id, c.id)} className="row ms-clip"><input type="date" name="date" defaultValue={t} aria-label="Datum" /><button className="small">Klipp</button></form>)}</td></tr>)}</tbody></table>}
      <h2>Avräkning från friskvårdsportal</h2>
      {o.open.length > 0 && <table className="small"><thead><tr><th>Portal</th><th className="num">Att få</th></tr></thead>
        <tbody>{o.open.map((p) => <tr key={p.portal} className="ms-open-row" data-portal={p.portal}><td>{p.portal}</td><td className="num">{kr(p.open)}</td></tr>)}</tbody></table>}
      <form action={settleAction.bind(null, id)} className="row ms-settle">
        <input name="portal" placeholder="Portal" maxLength={100} required aria-label="Portal" list="ms-portals" /><input name="gross" placeholder="Avräknat belopp" inputMode="decimal" required aria-label="Avräknat belopp" />
        <input name="fee" placeholder="Portalens avgift" inputMode="decimal" aria-label="Portalens avgift" /><input type="date" name="day" defaultValue={t} aria-label="Utbetald" />{bank}<button>Bokför</button>
      </form>
      {o.settlements.length > 0 && <p className="small muted">{o.settlements.map((s) => `${s.day} ${s.portal}: ${kr(s.gross)} kr, avgift ${kr(s.fee)} kr`).join(' · ')}</p>}
    </div>
  );
}
