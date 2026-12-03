import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { overview } from '@/lib/services/artworks';
import { disposeAction, registerAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function Art({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const o = await overview(company.id);
  const id = company.id;
  return (
    <div style={{ maxWidth: 1100 }}>
      <h1>Konst i verksamheten</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Konstverk som kan antas ha bestående värde får inte skrivas av (inkomstskattelagen 18 kap 3 §) – lagen har ingen beloppsgräns, utan det bedöms i varje enskilt fall, och Skatteverket nekar ofta avdrag för original.
        Dekorativa föremål utan bestående värde behandlas som inventarier: direktavdrag under ett halvt prisbasbelopp ({kr(o.half)} kr), annars avskrivning.</p>
      <div className="row">
        <div className="card stat"><div className="label">Konst med bestående värde</div><div className="value art-lasting">{kr(o.lasting)}</div></div>
        <div className="card stat"><div className="label">Skrivs av som inventarier</div><div className="value art-dep">{kr(o.depreciating)}</div></div>
      </div>
      <table className="small"><thead><tr><th>Konstverk</th><th>Inköpt</th><th className="num">Värde</th><th>Placering</th><th>Behandling</th><th></th></tr></thead>
        <tbody>{o.rows.map((r) => <tr key={r.id} className="art-row" data-title={r.title} data-treatment={r.treatment}>
          <td>{r.title}{r.artist ? <div className="muted">{r.artist}{r.original ? ', original' : ''}</div> : null}</td><td>{r.acquired_on}</td><td className="num">{kr(r.cost)}</td><td>{r.location}</td>
          <td>{r.label}{r.voucher_id ? <div><a href={`/c/${id}/verifikationer/${r.voucher_id}`}>verifikation</a></div> : null}</td>
          <td>{r.disposed_on ? <span className="muted">Avyttrad {r.disposed_on}</span> : <form action={disposeAction.bind(null, id, r.id)} className="row"><input type="date" name="disposed_on" defaultValue={today()} aria-label="Datum" /><button className="secondary">Avyttrad</button></form>}</td></tr>)}
          {!o.rows.length && <tr><td colSpan={6} className="muted">Inga konstverk registrerade.</td></tr>}</tbody></table>
      <h2>Registrera konstverk</h2>
      <form action={registerAction.bind(null, id)} className="card">
        <div className="row">
          <label>Titel<input name="title" maxLength={200} required /></label>
          <label>Konstnär<input name="artist" maxLength={200} /></label>
          <label>Placering<input name="location" maxLength={200} /></label>
          <label>Inköpt<input type="date" name="acquired_on" defaultValue={today()} required /></label>
          <label>Värde exkl. moms (kr)<input name="cost" inputMode="decimal" required /></label>
        </div>
        <div className="row">
          <label className="row small"><input type="checkbox" name="original" defaultChecked /> Original</label>
          <label className="row small"><input type="checkbox" name="lasting" defaultChecked /> Kan antas ha bestående värde</label>
          <label className="row small"><input type="checkbox" name="book" /> Bokför inköpet</label>
          <label>Betalkonto<input name="bank_account" inputMode="numeric" defaultValue="1930" style={{ maxWidth: '5rem' }} /></label>
        </div>
        <button>Registrera</button>
      </form>
    </div>
  );
}
