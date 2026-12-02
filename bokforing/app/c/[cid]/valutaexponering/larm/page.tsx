import Link from 'next/link';
import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr } from '@/lib/format';
import { overview } from '@/lib/services/fx-alerts';
import { checkAction, limitAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function FxAlerts({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const o = await overview(company.id);
  const id = company.id;
  return (
    <div style={{ maxWidth: 1000 }}>
      <h1>Valutakurslarm</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Öppna kund- och leverantörsfakturor i utländsk valuta värderas varje dag till aktuell kurs (Riksbankens mittkurs för EUR, USD, GBP och CHF, annars kursen under <Link href={`/c/${id}/valutaexponering`}>Valutaexponering</Link>). När den orealiserade kursförlusten passerar din gräns – per valuta eller totalt – larmar appen, med e-post om du vill.</p>
      <div className="row">
        <div className={`card stat ${o.total < 0 ? 'warn' : ''}`}><div className="label">Orealiserat resultat totalt</div><div className="value fa-total">{kr(o.total)}</div></div>
        <div className={`card stat ${o.open.length ? 'warn' : ''}`}><div className="label">Aktiva larm</div><div className="value fa-open">{o.open.length}</div></div>
      </div>
      {o.rows.length === 0 ? <p className="muted">Inga öppna fakturor i utländsk valuta.</p> : <table className="small"><thead><tr><th>Valuta</th><th className="num">Öppet netto (valuta)</th><th className="num">Bokfört</th><th className="num">Till dagens kurs</th><th className="num">Resultat</th><th>Kurs</th></tr></thead>
        <tbody>{o.rows.map((r) => <tr key={r.currency} className="fa-row" data-currency={r.currency}><td>{r.currency}</td><td className="num">{(r.open / 100).toLocaleString('sv-SE', { minimumFractionDigits: 2 })}</td><td className="num">{kr(r.booked)}</td><td className="num">{kr(r.valued)}</td>
          <td className={`num fa-result ${r.result < 0 ? 'danger' : ''}`}>{kr(r.result)}</td><td className="small">{r.rate == null ? 'saknas' : `${r.rate.toLocaleString('sv-SE')} (${r.source})`}</td></tr>)}</tbody></table>}
      <h2>Gränser</h2>
      <form action={limitAction.bind(null, id)} className="row card">
        <label>Valuta<select name="currency"><option value="ALL">Alla valutor totalt</option>{o.currencies.map((c) => <option key={c} value={c}>{c}</option>)}</select></label>
        <label>Larma vid förlust över (kr)<input name="limit" inputMode="decimal" placeholder="tomt tar bort gränsen" /></label>
        <label className="check"><input type="checkbox" name="email" defaultChecked /> E-post till ägarna</label>
        <div><button>Spara gräns</button></div>
      </form>
      {o.settings.length > 0 && <ul className="small">{o.settings.map((s) => <li key={s.currency} className="fa-limit" data-currency={s.currency}>{s.currency === 'ALL' ? 'Alla valutor' : s.currency}: {kr(s.limit_sek)}{s.email ? ' · e-post' : ''}</li>)}</ul>}
      {o.open.length > 0 && <div className="flash error fa-alerts">{o.open.map((e) => <div key={e.id}>{e.currency === 'ALL' ? 'Alla valutor' : e.currency}: förlust {kr(e.loss)} sedan {e.created_at.toISOString().slice(0, 10)}</div>)}</div>}
      <form action={checkAction.bind(null, id)}><button className="secondary">Kontrollera nu</button></form>
    </div>
  );
}
