import Link from 'next/link';
import { requireCompany } from '@/lib/server/auth';
import { overview } from '@/lib/services/working-time';

export const dynamic = 'force-dynamic';

export default async function WorkingTime({ params }: { params: Promise<{ cid: string }> }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'payroll' });
  const o = await overview(company.id);
  const b = `/c/${company.id}`;
  return (
    <div style={{ maxWidth: 1100 }}>
      <h1>Arbetstid enligt arbetstidslagen</h1>
      <p className="small">Kontroll av <Link href={`${b}/schema`}>schemat</Link> och tidrapporter med klockslag: dygnsvila minst 11 timmar, veckovila minst 36 timmar per vecka och allmän övertid högst {o.limits.ot4w} timmar per fyra veckor och {o.limits.otYear} timmar per kalenderår. Övertid räknas som arbetad tid över den anställdas ordinarie veckoarbetstid. Kollektivavtal kan ha andra regler.</p>
      <div className="row"><div className={`card stat ${o.flagged ? 'warn' : ''}`}><div className="label">Anställda att se över</div><div className="value wt-flagged">{o.flagged}</div></div></div>
      <table className="small">
        <thead><tr><th>Anställd</th><th className="num">Pass</th><th>Dygnsvila under 11 h</th><th>Veckovila under 36 h</th><th className="num">Övertid {o.year}</th><th className="num">Mest på fyra veckor</th></tr></thead>
        <tbody>{o.rows.map((r) => <tr key={r.id} className="wt-row" data-name={r.name} data-flagged={r.flagged ? '1' : '0'}>
          <td>{r.name}<div className="muted">{r.hoursPerWeek.toLocaleString('sv-SE')} h/vecka</div></td><td className="num">{r.passes}</td>
          <td className="wt-rest">{r.rest.length ? r.rest.slice(-5).map((x) => `${x.date} (${x.restHours.toLocaleString('sv-SE')} h)`).join(', ') : '–'}</td>
          <td className="wt-week">{r.week.length ? r.week.slice(-5).map((x) => `v. ${x.week} (${x.longestRestHours.toLocaleString('sv-SE')} h)`).join(', ') : '–'}</td>
          <td className={`num wt-ot-year ${r.ot.overYear ? 'danger' : r.ot.nearYear ? 'warn' : ''}`}>{r.ot.yearHours.toLocaleString('sv-SE')} h</td>
          <td className={`num wt-ot-4w ${r.ot.over4w ? 'danger' : ''}`}>{r.ot.max4wHours.toLocaleString('sv-SE')} h{r.ot.max4wFrom ? ` från ${r.ot.max4wFrom}` : ''}</td>
        </tr>)}</tbody>
      </table>
    </div>
  );
}
