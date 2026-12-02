import { requireCompany } from '@/lib/server/auth';
import { kr } from '@/lib/format';
import { OFFSETS } from '@/lib/cohorts';
import { overview } from '@/lib/services/cohorts';

export const dynamic = 'force-dynamic';

export default async function Cohorts({ params }: { params: Promise<{ cid: string }> }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'invoicing' });
  const o = await overview(company.id);
  return (
    <div style={{ maxWidth: 1000 }}>
      <h1>Kundkohorter och livstidsvärde</h1>
      <p className="small">Kunderna grupperas efter kvartalet för första fakturan. Tabellen visar hur stor andel som köpte igen ett, två, fyra och åtta kvartal senare. Livstidsvärdet är genomsnittlig fakturering per kund gånger bruttomarginalen ({o.grossMargin.toLocaleString('sv-SE')} % senaste 12 månaderna).</p>
      <div className="row">
        <div className="card stat"><div className="label">Kunder</div><div className="value">{o.total.customers}</div></div>
        <div className="card stat"><div className="label">Fakturerat per kund</div><div className="value ch-avg">{kr(o.total.avgRevenue)}</div></div>
        <div className="card stat"><div className="label">Livstidsvärde (bruttovinst per kund)</div><div className="value ch-clv">{kr(o.total.clv)}</div></div>
      </div>
      {o.cohorts.length === 0 ? <p className="muted">Inga fakturor ännu.</p> : <table className="small ch-table">
        <thead><tr><th>Första köp</th><th className="num">Kunder</th>{OFFSETS.map((k) => <th key={k} className="num">+{k} kv</th>)}<th className="num">Livstidsvärde</th></tr></thead>
        <tbody>{o.cohorts.map((c) => <tr key={c.quarter} className="ch-row" data-quarter={c.quarter}><td>{c.quarter}</td><td className="num">{c.customers}</td>
          {c.retention.map((r, i) => <td key={i} className="num" data-offset={OFFSETS[i]}>{r == null ? '' : `${r.toLocaleString('sv-SE')} %`}</td>)}<td className="num">{kr(c.clv)}</td></tr>)}</tbody>
      </table>}
      <h2>Värdefulla kunder som slutat köpa</h2>
      <p className="small muted">Den femtedel av kunderna som fakturerats mest, utan faktura de senaste 180 dagarna.</p>
      {o.lost.length === 0 ? <p className="muted small">Inga.</p> : <table className="small"><thead><tr><th>Kund</th><th className="num">Fakturerat totalt</th><th>Senaste faktura</th></tr></thead>
        <tbody>{o.lost.map((l) => <tr key={l.customer} className="ch-lost" data-name={l.name}><td>{l.name}</td><td className="num">{kr(l.total)}</td><td>{l.last}</td></tr>)}</tbody></table>}
    </div>
  );
}
