import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr } from '@/lib/format';
import { summary } from '@/lib/services/travel-policy';
import { saveAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function TravelPolicy({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const ctx = await requireCompany(cid, { perm: 'attest' }); // avvikelserna kan ses med attestbehörighet, policyn ändras bara av ägaren
  const { company } = ctx;
  const isOwner = ctx.role === 'owner';
  const o = await summary(company.id);
  const id = company.id, p = o.policy;
  const rows = Array.from({ length: 6 }, (_, i) => p.rules[i] ?? null);
  return (
    <div style={{ maxWidth: 950 }}>
      <h1>Resepolicy för utlägg</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Gränser per konto (för hotell gäller gränsen per natt om antalet nätter står i beskrivningen, t.ex. "2 nätter"), ord som inte ersätts och krav på kvitto. Avvikelser visas när en räkning är inskickad, så att den som attesterar ser dem innan attesten.{!p.saved && ' Standardpolicyn används tills du sparar en egen.'}</p>
      {isOwner && <form action={saveAction.bind(null, id)} className="card stack">
        <table className="small"><thead><tr><th>Konto</th><th>Benämning</th><th>Högst (kr)</th></tr></thead>
          <tbody>{rows.map((r, i) => <tr key={i}><td><input name={`account_${i + 1}`} defaultValue={r?.account ?? ''} inputMode="numeric" style={{ maxWidth: '6rem' }} aria-label={`Konto ${i + 1}`} /></td>
            <td><input name={`label_${i + 1}`} defaultValue={r?.label ?? ''} maxLength={100} aria-label={`Benämning ${i + 1}`} /></td><td><input name={`max_${i + 1}`} defaultValue={r ? String(r.max / 100) : ''} inputMode="decimal" aria-label={`Högst ${i + 1}`} /></td></tr>)}</tbody></table>
        <label>Ersätts inte (ord i beskrivningen, kommaseparerade)<input name="forbidden_words" defaultValue={p.forbiddenWords.join(', ')} /></label>
        <label>Kvitto krävs över (kr)<input name="receipt_over" defaultValue={p.receiptOver == null ? '' : String(p.receiptOver / 100)} inputMode="decimal" /></label>
        <div><button>Spara resepolicy</button></div>
      </form>}
      <h2>Avvikelser senaste sex månaderna</h2>
      {o.rows.length === 0 ? <p className="muted small">Inga avvikelser.</p> : <table className="small"><thead><tr><th>Månad</th><th>Anställd</th><th className="num">Avvikelser</th><th className="num">Belopp</th></tr></thead>
        <tbody>{o.rows.map((r) => <tr key={`${r.month}${r.employee}`} className="tp-row" data-employee={r.employee} data-month={r.month}><td>{r.month}</td><td>{r.employee}</td><td className="num tp-count">{r.deviations}</td><td className="num">{kr(r.amount)}</td></tr>)}</tbody></table>}
    </div>
  );
}
