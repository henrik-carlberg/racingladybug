import Link from 'next/link';
import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr } from '@/lib/format';
import { overview } from '@/lib/services/depreciation-forecast';
import { budgetAction, dateAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function DepreciationForecast({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const o = await overview(company.id);
  const id = company.id;
  let book = o.bookNow;
  const rows = o.rows.map((r) => { book = book + r.acquisitions - r.existing - r.planned; return { ...r, total: r.existing + r.planned, book }; });
  return (
    <div style={{ maxWidth: 1050 }}>
      <h1>Avskrivnings- och investeringsprognos</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Planenliga avskrivningar per år de kommande fem åren från och med {o.from}: befintliga tillgångar i anläggningsregistret och godkända investeringskalkyler som ännu inte är anskaffade.
        Visar påverkan på resultatet, det bokförda värdet och kassaflödet för anskaffningarna. Prognosen kan skrivas in i resultatbudgeten per avskrivningskonto.</p>
      <div className="row"><div className="card stat"><div className="label">Bokfört värde i dag</div><div className="value df-book">{kr(o.bookNow)}</div></div></div>
      <table className="df-years"><thead><tr><th>År</th><th className="num">Befintliga</th><th className="num">Planerade</th><th className="num">Avskrivningar</th><th className="num">Anskaffningar</th><th className="num">Bokfört värde vid årets slut</th></tr></thead>
        <tbody>{rows.map((r) => <tr key={r.year} className="df-row" data-year={r.year}><td>{r.year}</td><td className="num">{kr(r.existing)}</td><td className="num">{kr(r.planned)}</td><td className="num df-total"><strong>{kr(r.total)}</strong></td><td className="num">{kr(r.acquisitions)}</td><td className="num">{kr(r.book)}</td></tr>)}</tbody></table>

      <h2>Planerade investeringar</h2>
      <table className="small df-plans"><tbody>{o.plans.map((p) => <tr key={p.id} data-name={p.name}><td>{p.name}</td><td className="num">{kr(p.amount)}</td><td>{p.lifeYears} år</td>
        <td><form action={dateAction.bind(null, id, p.id)} className="row" style={{ gap: '.25rem' }}><input type="date" name="planned_date" defaultValue={p.planned ?? ''} /><button className="link">Spara datum</button></form></td></tr>)}
        {!o.plans.length && <tr><td className="muted">Inga godkända investeringskalkyler som väntar på anskaffning. <Link href={`/c/${id}/investeringar`}>Investeringskalkyler</Link></td></tr>}</tbody></table>

      <h2>Tillgångar</h2>
      <table className="small df-assets"><thead><tr><th>Tillgång</th><th className="num">Anskaffning</th><th className="num">Avskrivet</th><th className="num">Bokfört värde</th><th>Livslängd</th></tr></thead>
        <tbody>{o.assets.map((a) => <tr key={a.id}><td>{a.name}</td><td className="num">{kr(a.cost)}</td><td className="num">{kr(a.booked)}</td><td className="num">{kr(a.book)}</td><td>{a.lifeMonths} mån</td></tr>)}</tbody></table>
      <form action={budgetAction.bind(null, id)} className="card row"><span className="small" style={{ flex: '1 1 300px' }}>Skriver avskrivningarna per månad och konto in i resultatbudgeten (planerade investeringar på 7832).</span><div><button>För över till budgeten</button></div></form>
    </div>
  );
}
