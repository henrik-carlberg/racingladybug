import Link from 'next/link';
import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr } from '@/lib/format';
import { COVERS } from '@/lib/insured-values';
import { overview } from '@/lib/services/insured-values';
import { insuredAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function InsuredValues({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const o = await overview(company.id);
  const id = company.id;
  return (
    <div style={{ maxWidth: 1050 }}>
      <h1>Försäkringsvärden</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Försäkringsbeloppen jämförs med egendomens återanskaffningsvärde (anskaffningsvärdet i <Link href={`/c/${id}/anlaggningar`}>anläggningsregistret</Link>, IT-utrustning och lagrets värde) och det bokförda värdet. Ange försäkringsbelopp och vad varje försäkring avser nedan. Försäkringar som förnyas inom 60 dagar visas också.</p>
      <div className="row"><div className={`card stat ${o.warnings ? 'warn' : ''}`}><div className="label">Att se över</div><div className="value iv-warnings">{o.warnings}</div></div></div>
      <table className="small"><thead><tr><th>Egendom</th><th className="num">Återanskaffningsvärde</th><th className="num">Bokfört värde</th><th className="num">Försäkrat</th><th>Bedömning</th></tr></thead>
        <tbody>{o.rows.map((r) => <tr key={r.covers} className="iv-row" data-covers={r.covers} data-state={r.missing ? 'missing' : r.under ? 'under' : 'ok'}><td>{COVERS[r.covers]}</td><td className="num">{kr(r.replacement)}</td><td className="num">{kr(r.book)}</td>
          <td className="num">{r.insured == null ? '–' : kr(r.insured)}</td>
          <td>{r.missing ? <span className="badge danger">Ingen försäkring</span> : r.under ? <span className="badge warn">Underförsäkrat {kr(r.gap)}</span> : <span className="badge ok">Täckt</span>}</td></tr>)}</tbody></table>
      {o.renewals.length > 0 && <p className="small iv-renewals">Förnyas snart: {o.renewals.map((p) => `${p.insurer} ${p.kind} (${p.end_date})`).join(', ')}</p>}
      <h2>Försäkringar</h2>
      {o.policies.length === 0 ? <p className="muted small">Lägg först upp försäkringar under <Link href={`/c/${id}/forsakringar`}>Försäkringar</Link>.</p> :
        <table className="small"><thead><tr><th>Försäkring</th><th>Avser</th><th>Försäkringsbelopp</th><th></th></tr></thead>
          <tbody>{o.policies.map((p) => <tr key={p.id} className="iv-policy" data-kind={p.kind}><td>{p.insurer} – {p.kind}{p.policy_no ? ` (${p.policy_no})` : ''}</td>
            <td colSpan={3}><form action={insuredAction.bind(null, id, p.id)} className="row" style={{ gap: '.3rem' }}>
              <select name="covers" defaultValue={p.covers ?? ''} aria-label="Avser"><option value="">–</option>{Object.entries(COVERS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
              <input name="insured_amount" defaultValue={p.insured_amount == null ? '' : String(p.insured_amount / 100)} inputMode="decimal" aria-label="Försäkringsbelopp" />
              <button className="secondary">Spara</button></form></td></tr>)}</tbody></table>}
    </div>
  );
}
