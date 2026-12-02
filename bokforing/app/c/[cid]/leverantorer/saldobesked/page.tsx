import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { overview } from '@/lib/services/supplier-statements';
import { checkAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function Statements({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'purchasing' });
  const o = await overview(company.id);
  const id = company.id;
  return (
    <div style={{ maxWidth: 1000 }}>
      <h1>Avstämning mot saldobesked</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Klistra in leverantörens saldobesked eller kontoutdrag: en rad per faktura med fakturanummer och öppet belopp (åtskilda av semikolon eller tabb). Det jämförs med leverantörsreskontran per beskedets datum – fakturor som saknas hos oss, fakturor leverantören inte har med (till exempel betalningar de inte registrerat) och belopp som skiljer.</p>
      <form action={checkAction.bind(null, id)} className="card stack">
        <div className="row"><label>Leverantör<select name="supplier_id">{o.suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
          <label>Saldobeskedets datum<input type="date" name="statement_date" defaultValue={today()} max={today()} /></label></div>
        <label>Rader<textarea name="lines" rows={8} placeholder={'Fakturanr;Belopp\n10045;12 500,00'} required /></label>
        <div><button>Stäm av</button></div>
      </form>
      <h2>Senast avstämt</h2>
      <table className="small"><thead><tr><th>Leverantör</th><th>Datum</th><th>Resultat</th></tr></thead>
        <tbody>{o.suppliers.map((s) => <tr key={s.id} className="ss-supplier" data-name={s.name}><td>{s.name}</td><td>{s.last ?? '–'}</td><td>{s.ok == null ? '' : s.ok ? <span className="badge ok">Stämmer</span> : <span className="badge warn">Avvikelser</span>}</td></tr>)}</tbody></table>
      {o.checks.map((c) => <section key={c.id} className="card ss-check" data-supplier={c.supplier} data-ok={c.ok ? '1' : '0'}>
        <h2>{c.supplier} per {c.statement_date}</h2>
        <p className="small">Enligt leverantören <span className="ss-theirs">{kr(c.their_total)}</span> · enligt reskontran <span className="ss-ours">{kr(c.our_total)}</span> · skillnad {kr(c.their_total - c.our_total)}</p>
        {c.result.missingHere.length > 0 && <div className="small ss-missing-here"><b>Saknas hos oss:</b> {c.result.missingHere.map((r) => `${r.number} (${kr(r.amount)})`).join(', ')}</div>}
        {c.result.missingThere.length > 0 && <div className="small ss-missing-there"><b>Finns inte på beskedet:</b> {c.result.missingThere.map((r) => `${r.number} (${kr(r.amount)})`).join(', ')}</div>}
        {c.result.diff.length > 0 && <div className="small ss-diff"><b>Belopp skiljer:</b> {c.result.diff.map((r) => `${r.number}: leverantören ${kr(r.theirs)}, vi ${kr(r.ours)}`).join(', ')}</div>}
        {c.ok && <div className="small">Alla {c.result.matched.length} fakturor stämmer.</div>}
      </section>)}
    </div>
  );
}
