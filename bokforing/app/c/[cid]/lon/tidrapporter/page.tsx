import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { overview } from '@/lib/services/time-reminders';
import { remindAction } from './actions';

export const dynamic = 'force-dynamic';
const h = (m: number) => `${(Math.round((m / 60) * 10) / 10).toLocaleString('sv-SE')} h`;

export default async function TimeReports({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'payroll' });
  const o = await overview(company.id);
  return (
    <div style={{ maxWidth: 900 }}>
      <h1>Tidrapportering – veckan {o.week}</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Anställda som rapporterar tid jämförs med schemat (eller veckoarbetstiden minus frånvaro). Den som saknar mer än en timme får en påminnelse med pushnotis och e-post på måndagar – eller direkt med knappen.</p>
      <div className="row"><div className={`card stat ${o.missing ? 'warn' : ''}`}><div className="label">Saknar tid</div><div className="value tr-missing">{o.missing}</div></div></div>
      {o.missing > 0 && <form action={remindAction.bind(null, company.id)}><button>Skicka påminnelser nu</button></form>}
      {o.rows.length === 0 ? <p className="muted">Ingen rapporterar tid ännu.</p> : <table className="small"><thead><tr><th>Anställd</th><th className="num">Förväntat</th><th className="num">Rapporterat</th><th className="num">Saknas</th><th></th></tr></thead>
        <tbody>{o.rows.map((r) => <tr key={r.id} className="tr-row" data-name={r.name} data-missing={r.missing ? '1' : '0'} data-reminded={r.reminded ? '1' : '0'}><td>{r.name}</td><td className="num">{h(r.expected)}</td><td className="num">{h(r.reported)}</td>
          <td className={`num ${r.missing ? 'danger' : ''}`}>{r.missing ? h(r.missing) : '–'}</td><td>{r.reminded && <span className="badge">Påmind</span>}</td></tr>)}</tbody></table>}
    </div>
  );
}
