import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { overview } from '@/lib/services/crowdfunding';
import { campaignAction, deliveredAction, settleAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function Crowdfunding({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const o = await overview(company.id);
  const id = company.id;
  return (
    <div style={{ maxWidth: 1150 }}>
      <h1>Gräsrotsfinansiering</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Hur pengarna från en gräsrotskampanj bokförs beror på vad bidragsgivarna får tillbaka. Belöningar är förskott på försäljning – utgående moms redovisas när betalningen tas emot.
        Rena gåvor utan motprestation är en övrig intäkt utan moms. Lån bokförs som skuld och amorteras enligt villkoren. Får bidragsgivarna aktier ökas aktiekapitalet med kvotvärdet och resten går till överkursfonden.
        Plattformens avgift dras av som kostnad med avdrag för ingående moms.</p>
      <table className="small"><thead><tr><th>Kampanj</th><th>Typ</th><th className="num">Mål</th><th>Slutar</th><th>Avräkning</th></tr></thead>
        <tbody>{o.campaigns.map((c) => <tr key={c.id} className="cf-row" data-name={c.name} data-kind={c.kind}>
          <td>{c.name}<div className="muted">{c.platform}</div></td><td>{c.label}{c.kind === 'reward' ? `, ${c.vat_rate} % moms` : ''}{c.kind === 'loan' ? `, ${c.interest_pct} % i ${c.term_months} mån` : ''}</td>
          <td className="num">{c.goal ? kr(c.goal) : '–'}</td><td className={c.pending ? 'bad' : ''}>{c.ends_on}</td>
          <td>{c.s ? <div className="cf-settled">
            <span className="good">Insamlat {kr(c.s.raised)} kr{c.pct != null ? ` (${c.pct} %)` : ''}, utbetalt {kr(c.s.payout)} kr {c.s.paid_on}</span>
            {c.kind === 'reward' && (c.s.delivered_on ? <div className="good small cf-delivered">Levererat {c.s.delivered_on}</div>
              : <form action={deliveredAction.bind(null, id, c.id)} className="row"><input type="date" name="delivered_on" defaultValue={today()} aria-label="Levererat" /><button className="secondary">Belöningar levererade</button></form>)}
            {c.plan.length > 0 && <details className="small"><summary>Amorteringsplan</summary><table className="small cf-plan"><thead><tr><th>Månad</th><th className="num">Amortering</th><th className="num">Ränta</th><th className="num">Kvar</th></tr></thead>
              <tbody>{c.plan.slice(0, 24).map((p) => <tr key={p.n}><td>{p.n}</td><td className="num">{kr(p.amortization)}</td><td className="num">{kr(p.interest)}</td><td className="num">{kr(p.balance)}</td></tr>)}</tbody></table></details>}
          </div> : <form action={settleAction.bind(null, id, c.id)} className="row">
            <input name="raised" inputMode="decimal" placeholder="Insamlat" aria-label="Insamlat" style={{ maxWidth: '7rem' }} required />
            <input name="fee" inputMode="decimal" placeholder="Avgift" aria-label="Avgift" style={{ maxWidth: '6rem' }} />
            <input name="fee_vat" inputMode="decimal" placeholder="Moms på avgift" aria-label="Moms på avgift" style={{ maxWidth: '6rem' }} />
            {c.kind === 'equity' && <input name="shares" inputMode="numeric" placeholder="Antal aktier" aria-label="Antal aktier" style={{ maxWidth: '6rem' }} required />}
            <input type="date" name="paid_on" defaultValue={today()} aria-label="Utbetalt" />
            <button className="secondary">Bokför utbetalning</button></form>}</td></tr>)}
          {!o.campaigns.length && <tr><td colSpan={5} className="muted">Inga kampanjer.</td></tr>}</tbody></table>
      <h2>Ny kampanj</h2>
      <form action={campaignAction.bind(null, id)} className="card">
        <div className="row">
          <label>Kampanj<input name="name" maxLength={200} required /></label>
          <label>Plattform<input name="platform" maxLength={100} required /></label>
          <label>Typ<select name="kind"><option value="reward">Belöning (förköp)</option><option value="donation">Gåva</option><option value="loan">Lån</option><option value="equity">Aktier</option></select></label>
          <label>Mål (kr)<input name="goal" inputMode="decimal" /></label>
          <label>Slutar<input type="date" name="ends_on" required /></label>
        </div>
        <div className="row small">
          <label>Moms på belöningar<select name="vat_rate"><option value="25">25 %</option><option value="12">12 %</option><option value="6">6 %</option><option value="0">0 %</option></select></label>
          <label>Ränta lån (%)<input name="interest_pct" inputMode="decimal" style={{ maxWidth: '5rem' }} /></label>
          <label>Löptid (mån)<input name="term_months" inputMode="numeric" style={{ maxWidth: '5rem' }} /></label>
          <label>Kvotvärde per aktie (kr)<input name="quota_value" inputMode="decimal" style={{ maxWidth: '6rem' }} /></label>
        </div>
        <button>Lägg till</button>
      </form>
    </div>
  );
}
