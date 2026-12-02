import Link from 'next/link';
import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr } from '@/lib/format';
import { overview } from '@/lib/services/parental-pay';
import { payAction, rulesAction } from './actions';

export const dynamic = 'force-dynamic';

const pct = (n: number) => `${Math.round(n * 100)} %`;

export default async function ParentalPay({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'payroll' });
  const o = await overview(company.id);
  const id = company.id, r = o.rules;
  return (
    <div style={{ maxWidth: 1050 }}>
      <h1>Föräldralön</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Utfyllnad till föräldrapenningen enligt kollektivavtal eller anställningsavtal. Föräldralönen räknas ur godkänd föräldraledighet i <Link href={`/c/${id}/lon/franvaro`}>frånvaron</Link>,
        med hänsyn till ledighetens omfattning, och förbrukar rätten i hela månader. Varje månad läggs som en lönerad på en lönekörning som inte är bokförd.{!r.saved && ' Standardreglerna används tills du sparar egna.'}</p>
      <form action={rulesAction.bind(null, id)} className="row card">
        <label>Procent av månadslönen<input name="percent" defaultValue={String(r.percent).replace('.', ',')} inputMode="decimal" style={{ maxWidth: '6rem' }} /></label>
        <label>Högst antal månader<input name="max_months" defaultValue={String(r.maxMonths).replace('.', ',')} inputMode="decimal" style={{ maxWidth: '6rem' }} /></label>
        <label>Krav på anställningstid (månader)<input name="min_employment_months" type="number" min={0} max={120} defaultValue={r.minEmploymentMonths} /></label>
        <label>Lönetak per månad (kr, valfritt)<input name="salary_cap" defaultValue={r.salaryCap == null ? '' : String(r.salaryCap / 100)} inputMode="decimal" /></label>
        <div><button>Spara regler</button></div>
      </form>
      {o.rows.length === 0 && <p className="muted small">Ingen godkänd föräldraledighet de senaste två åren.</p>}
      {o.rows.map((e) => <section key={e.id} className="card pp-emp" data-name={e.name}>
        <h2>{e.name}</h2>
        {!e.eligible ? <p className="warn small pp-reason">{e.reason}</p> : <>
          <p className="small">Intjänat <strong className="pp-earned">{kr(e.earned)}</strong> kr · utlagt på lön <strong className="pp-paid">{kr(e.paid)}</strong> kr · kvar <span className="pp-left">{e.remainingMonths.toLocaleString('sv-SE')}</span> månader</p>
          <table className="small"><thead><tr><th>Månad</th><th className="num">Ledig</th><th className="num">Förbrukat</th><th className="num">Föräldralön</th><th>Lön</th></tr></thead>
            <tbody>{e.months.map((m) => <tr key={m.month} className="pp-month" data-month={m.month}><td>{m.month}</td><td className="num">{pct(m.share)}</td><td className="num">{m.used.toLocaleString('sv-SE')}</td><td className="num pp-amount">{kr(m.amount)}</td>
              <td>{m.amount <= 0 ? '–' : m.paidIn ? <span className="pp-paidin">Lagd på {m.paidIn}</span> : !m.due ? <span className="muted">Kommande</span> : o.runs.length ?
                <form action={payAction.bind(null, id, e.id, m.month)} className="row"><select name="run_id" aria-label="Lönekörning">{o.runs.map((x) => <option key={x.id} value={x.id}>{x.period}</option>)}</select><button className="secondary">Lägg på lönen</button></form>
                : <span className="muted">Skapa en lönekörning</span>}</td></tr>)}</tbody></table></>}
      </section>)}
    </div>
  );
}
