import Link from 'next/link';
import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { overview } from '@/lib/services/price-increase';
import { applyAction, cancelAction, createAction, notifyAction } from './actions';

export const dynamic = 'force-dynamic';
const STATUS: Record<string, string> = { planned: 'Planerad', applied: 'Genomförd', cancelled: 'Avbruten' };

export default async function PriceIncrease({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'invoicing' });
  const sp = await searchParams;
  const pct = Math.max(-49, Math.min(100, Number(String(sp.pct ?? '5').replace(',', '.')) || 5));
  const roundKr = sp.round !== '0';
  const o = await overview(company.id, pct, roundKr);
  const id = company.id, pv = o.preview, t = today();
  return (
    <div style={{ maxWidth: 1100 }}>
      <h1>Prishöjning</h1>
      <Flash searchParams={searchParams} />
      <p className="small">En generell prishöjning i procent på artiklarnas försäljningspris, kundspecifika nettopriser i prisavtal och raderna i aktiva avtal. Effekten räknas på volymerna de senaste tolv månaderna.
        Planera höjningen från ett datum, avisera kunderna och genomför den – planerade höjningar genomförs också automatiskt när datumet har kommit.</p>
      <form className="row card"><label>Höjning %<input name="pct" defaultValue={String(pct)} inputMode="decimal" style={{ width: '5rem' }} /></label>
        <label>Avrunda<select name="round" defaultValue={roundKr ? '1' : '0'}><option value="1">Till hela kronor</option><option value="0">Till ören</option></select></label><div><button className="secondary">Räkna</button></div></form>
      <div className="row">
        <div className="card stat"><div className="label">Artiklar ({pv.products.length})</div><div className="value ph-product-effect">{kr(pv.productEffect)}</div><div className="small muted">mer per år</div></div>
        <div className="card stat"><div className="label">Avtal ({pv.contracts.length})</div><div className="value ph-contract-effect">{kr(pv.contractEffect)}</div><div className="small muted">mer per år</div></div>
        <div className="card stat"><div className="label">Kundprisavtal</div><div className="value">{pv.agreements}</div><div className="small muted">nettopriser</div></div>
      </div>
      {pv.products.length > 0 && <table className="small ph-products"><thead><tr><th>Artikel</th><th className="num">Pris</th><th className="num">Nytt pris</th><th className="num">Sålt 12 mån</th></tr></thead>
        <tbody>{pv.products.map((p) => <tr key={p.id} data-name={p.name}><td>{p.name}</td><td className="num">{kr(p.price)}</td><td className="num ph-next">{kr(p.next)}</td><td className="num">{p.volume12.toLocaleString('sv-SE')}</td></tr>)}</tbody></table>}
      {pv.contracts.length > 0 && <table className="small ph-contracts"><thead><tr><th>Avtal</th><th>Kund</th><th className="num">Per år</th><th className="num">Efter höjning</th></tr></thead>
        <tbody>{pv.contracts.map((c) => <tr key={c.id}><td>{c.name}</td><td>{c.customer}</td><td className="num">{kr(c.yearly)}</td><td className="num">{kr(c.next)}</td></tr>)}</tbody></table>}

      <h2>Planera</h2>
      <form action={createAction.bind(null, id)} className="card stack">
        <div className="row"><label>Höjning %<input name="pct" defaultValue={String(pct)} inputMode="decimal" required style={{ width: '5rem' }} /></label><label>Gäller från<input type="date" name="effective_date" defaultValue={t} required /></label>
          <label className="small"><input type="checkbox" name="round_kr" defaultChecked={roundKr} /> Avrunda till hela kronor</label></div>
        <div className="row small"><label><input type="checkbox" name="products" defaultChecked /> Artiklar</label><label><input type="checkbox" name="agreements" defaultChecked /> Kundprisavtal</label><label><input type="checkbox" name="contracts" defaultChecked /> Avtal</label></div>
        <label>Meddelande till kunderna<textarea name="message" rows={3} maxLength={2000} placeholder="T.ex. orsaken till höjningen" /></label>
        <div><button>Planera prishöjningen</button></div>
      </form>

      {o.plans.length > 0 && <><h2>Prishöjningar</h2>
        <table className="ph-plans"><tbody>{o.plans.map((p) => <tr key={p.id} className="ph-plan" data-status={p.status}><td>{p.pct.toLocaleString('sv-SE')} % från {p.effective_date}</td><td className="small">{[p.products && 'artiklar', p.agreements && 'prisavtal', p.contracts && 'avtal'].filter(Boolean).join(', ')}</td>
          <td>{STATUS[p.status]}{p.status === 'applied' && ` ${p.applied_at} (${p.changed} priser)`}{p.notified > 0 && ` · ${p.notified} aviserade`}</td>
          <td>{p.status === 'planned' && <>{p.effective_date <= t && <form action={applyAction.bind(null, id, p.id)} style={{ display: 'inline' }}><button className="link">Genomför</button></form>} <form action={cancelAction.bind(null, id, p.id)} style={{ display: 'inline' }}><button className="link">Avbryt</button></form></>}
            {p.status !== 'cancelled' && o.mail && <form action={notifyAction.bind(null, id, p.id)} style={{ display: 'inline' }}> <button className="link">Avisera kunderna</button></form>}</td></tr>)}</tbody></table></>}
      <p className="small"><Link href={`/c/${id}/prisavtal`}>Kundprisavtal</Link> · <Link href={`/c/${id}/indexering`}>Indexuppräkning av avtal</Link></p>
    </div>
  );
}
