import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { overview } from '@/lib/services/travel-vmb';
import { bookAction, costAction, packageAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function TravelVmb({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const o = await overview(company.id);
  const id = company.id;
  return (
    <div style={{ maxWidth: 1150 }}>
      <h1>Vinstmarginalbeskattning av resetjänster</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Säljer du resor i eget namn med köpta resetjänster (transport, logi, utflykter) tas momsen ut på marginalen: resans pris minus kostnaderna för resetjänsterna, båda inklusive moms.
        Momsen är 25 % räknat på marginalen exklusive moms, alltså 20 % av marginalen. Ingående moms på resetjänsterna får inte dras av. Den del av marginalen som avser resetjänster utanför EU är undantagen från moms.
        En negativ marginal ger ingen moms. Beskattningsunderlaget hamnar i ruta 07 och momsen i ruta 10. Vinstmarginalbeskattning av begagnade varor finns under <a href={`/c/${id}/vmb`}>Vinstmarginalbeskattning</a>.</p>
      <div className="row">
        <div className="card stat"><div className="label">Beskattningsunderlag (ruta 07)</div><div className="value tv-base">{kr(o.totals.base)}</div></div>
        <div className="card stat"><div className="label">Moms (ruta 10)</div><div className="value tv-vat">{kr(o.totals.vat)}</div></div>
        <div className="card stat"><div className="label">Undantaget utanför EU</div><div className="value tv-exempt">{kr(o.totals.exempt)}</div></div>
      </div>
      {o.rows.map((r) => <div key={r.id} className="card tv-trip" data-name={r.name} data-booked={String(!!r.voucher_id)}>
        <h2>{r.name} <span className="muted small">{r.departs_on} – {r.returns_on}{r.customer ? `, ${r.customer}` : ''}</span></h2>
        <table className="small"><thead><tr><th>Leverantör</th><th>Avser</th><th className="num">Kostnad inkl. moms</th><th>Utanför EU</th></tr></thead>
          <tbody>{r.costs.map((c) => <tr key={c.id}><td>{c.supplier}</td><td>{c.description}</td><td className="num">{kr(c.amount)}</td><td>{c.outside_eu ? 'Ja' : ''}</td></tr>)}
            {!r.costs.length && <tr><td colSpan={4} className="muted">Inga resetjänster inlagda.</td></tr>}</tbody>
          <tfoot>
            <tr><th>Pris</th><th></th><th className="num">{kr(r.price)}</th><th></th></tr>
            <tr><th>Marginal</th><th></th><th className={`num tv-margin ${r.s.margin < 0 ? 'bad' : ''}`}>{kr(r.s.margin)}</th><th>{r.s.outsidePct ? `${String(r.s.outsidePct).replace('.', ',')} % utanför EU` : ''}</th></tr>
            <tr><th>Moms</th><th></th><th className="num tv-tvat">{kr(r.s.vat)}</th><th></th></tr>
          </tfoot></table>
        {r.voucher_id ? <p className="small good">Bokförd – <a href={`/c/${id}/verifikationer/${r.voucher_id}`}>verifikation</a></p> : <>
          <form action={costAction.bind(null, id, r.id)} className="row">
            <input name="supplier" placeholder="Leverantör" maxLength={200} required aria-label="Leverantör" />
            <input name="description" placeholder="Avser (t.ex. hotell)" maxLength={200} aria-label="Avser" />
            <input name="amount" inputMode="decimal" placeholder="Kostnad inkl. moms" required aria-label="Kostnad" style={{ maxWidth: '9rem' }} />
            <label className="row small"><input type="checkbox" name="outside_eu" /> Utanför EU</label>
            <button className="secondary">Lägg till kostnad</button>
          </form>
          {r.costs.length > 0 && <form action={bookAction.bind(null, id, r.id)} className="row"><input type="date" name="date" defaultValue={today()} aria-label="Datum" /><button>Bokför resan</button>{r.pending && <span className="small bad">Resan har gått</span>}</form>}
        </>}
      </div>)}
      <h2>Ny resa</h2>
      <form action={packageAction.bind(null, id)} className="card">
        <div className="row">
          <label>Resa<input name="name" maxLength={200} required /></label>
          <label>Kund<input name="customer" maxLength={200} /></label>
          <label>Avresa<input type="date" name="departs_on" required /></label>
          <label>Hemresa<input type="date" name="returns_on" required /></label>
          <label>Pris inkl. moms (kr)<input name="price" inputMode="decimal" required /></label>
        </div>
        <button>Registrera resa</button>
      </form>
    </div>
  );
}
