import Link from 'next/link';
import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr } from '@/lib/format';
import { overview } from '@/lib/services/price-trends';
import { inflationAction, renegotiateAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function PriceTrends({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const o = await overview(company.id);
  const id = company.id;
  return (
    <div style={{ maxWidth: 1050 }}>
      <h1>Prisutveckling hos leverantörer</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Genomsnittligt belopp per faktura och kostnadskonto senaste 12 månaderna jämfört med de 12 månaderna före (minst två fakturor i båda perioderna). Ange inflationen – KPI-förändringen senaste året enligt SCB – så visas leverantörer som höjt mer än så och vad det kostar per år. En leverantör kan läggas till som omförhandling i <Link href={`/c/${id}/besparingar`}>besparingsprogrammet</Link>.</p>
      <form action={inflationAction.bind(null, id)} className="row card">
        <label>Inflation (KPI-förändring, %)<input name="inflation_pct" defaultValue={String(o.inflation).replace('.', ',')} inputMode="decimal" /></label>
        <div><button>Spara inflation</button></div>
      </form>
      <div className="row">
        <div className={`card stat ${o.above.length ? 'warn' : ''}`}><div className="label">Höjt mer än inflationen</div><div className="value pt-above">{o.above.length}</div></div>
        <div className="card stat"><div className="label">Extra kostnad per år</div><div className="value pt-extra">{kr(o.extra)}</div></div>
      </div>
      {o.rows.length === 0 ? <p className="muted">Inte tillräckligt med leverantörsfakturor för att jämföra.</p> : <table className="small">
        <thead><tr><th>Leverantör</th><th>Konto</th><th className="num">Snitt året före</th><th className="num">Snitt senaste året</th><th className="num">Förändring</th><th className="num">Extra per år</th><th></th></tr></thead>
        <tbody>{o.rows.map((r) => <tr key={`${r.supplier}:${r.account}`} className="pt-row" data-supplier={r.name} data-account={r.account} data-above={r.aboveInflation ? '1' : '0'}>
          <td>{r.name}</td><td>{r.account}</td><td className="num">{kr(r.before)}</td><td className="num">{kr(r.after)}</td>
          <td className={`num pt-change ${r.aboveInflation ? 'danger' : ''}`}>{r.change.toLocaleString('sv-SE')} %</td><td className="num">{kr(r.extra)}</td>
          <td>{r.aboveInflation && (r.hasAction ? <span className="badge">Omförhandlas</span> : <form action={renegotiateAction.bind(null, id)}><input type="hidden" name="supplier" value={r.supplier} /><input type="hidden" name="account" value={r.account} /><button className="secondary">Omförhandla</button></form>)}</td>
        </tr>)}</tbody>
      </table>}
    </div>
  );
}
