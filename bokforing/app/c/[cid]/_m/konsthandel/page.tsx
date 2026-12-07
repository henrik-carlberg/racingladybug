import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { overview } from '@/lib/services/art-dealer';
import { reportAction, sellAction, workAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function ArtDealer({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const o = await overview(company.id);
  const id = company.id;
  return (
    <div style={{ maxWidth: 1200 }}>
      <h1>Konsthandel och följerätt</h1>
      <Flash searchParams={searchParams} />
      <p className="small">När konstnären själv (eller dödsboet) säljer sina verk är momsen 12 % – det gäller enskild firma, inte aktiebolag. Förmedlar galleriet i konstnärens namn är bara provisionen galleriets intäkt (25 % moms) och konstnärens del en skuld.
        Inköpta verk säljs med vinstmarginalbeskattning. Vid vidareförsäljning genom en konsthandlare har konstnären rätt till följerätt när priset utan moms är minst {kr(o.threshold)} kr (1/20 prisbasbelopp) och konstnären lever eller dog för mindre än 70 år sedan.
        Följerätten är 5 % upp till 50 000 euro och lägre procent därutöver, högst 12 500 euro per verk.</p>
      {o.unreported.length > 0 && <p className="small bad ad-unreported">Följerätt att redovisa: <b>{kr(o.unreportedSum)}</b> kr för {o.unreported.length} verk.</p>}
      <h2>Lägg till verk</h2>
      <form action={workAction.bind(null, id)} className="card row ad-new">
        <input name="title" placeholder="Titel" maxLength={200} required aria-label="Titel" />
        <input name="artist" placeholder="Konstnär" maxLength={200} required aria-label="Konstnär" />
        <select name="mode" aria-label="Typ"><option value="commission">Förmedling i konstnärens namn</option><option value="own">Inköpt verk (VMB)</option><option value="artist">Eget verk (12 % moms)</option></select>
        <label className="small">Provision %<input name="commission_pct" inputMode="decimal" defaultValue="40" style={{ maxWidth: '4rem' }} /></label>
        <label className="small">Inköpspris (kr)<input name="purchase" inputMode="decimal" style={{ maxWidth: '7rem' }} /></label>
        <label className="small"><input type="checkbox" name="resale" /> Vidareförsäljning</label>
        <label className="small"><input type="checkbox" name="protected" defaultChecked /> Upphovsrätten gäller</label>
        <label className="small">Datum<input type="date" name="acquired_on" defaultValue={today()} required /></label>
        <label className="small">Bankkonto<input name="bank_account" defaultValue="1930" inputMode="numeric" style={{ maxWidth: '5rem' }} /></label>
        <button>Lägg till</button>
      </form>
      <h2>Verk</h2>
      <table className="small"><thead><tr><th>Verk</th><th>Typ</th><th className="num">Inköp</th><th>Försäljning</th></tr></thead>
        <tbody>{o.works.map((w) => <tr key={w.id} className="ad-work" data-title={w.title}>
          <td><b>{w.title}</b><div className="muted">{w.artist}{w.mode === 'commission' ? ` · provision ${String(w.commission_pct).replace('.', ',')} %` : ''}{w.resale ? ' · vidareförsäljning' : ''}{w.mode !== 'artist' && !w.protected ? ' · utan upphovsrätt' : ''}</div></td>
          <td>{w.label}</td><td className="num">{w.mode === 'own' ? kr(w.purchase) : ''}</td>
          <td>{w.sold_on ? <div className="ad-sold">
              {w.sale_voucher_id ? <a href={`/c/${id}/verifikationer/${w.sale_voucher_id}`}>{w.sold_on}</a> : w.sold_on} {kr(w.price)} kr{w.buyer ? ` till ${w.buyer}` : ''} · moms <span className="ad-vat">{kr(w.vat)}</span> kr
              {w.artist_share != null ? <> · konstnären <span className="ad-share">{kr(w.artist_share)}</span> kr</> : null}
              {w.resale_right ? <> · följerätt <span className="ad-rr">{kr(w.resale_right)}</span> kr {w.reported_on ? <span className="good">redovisad {w.reported_on}</span> :
                <form action={reportAction.bind(null, id, w.id)} className="row" style={{ display: 'inline-flex' }}><input type="date" name="date" defaultValue={today()} aria-label="Datum" /><input name="bank_account" defaultValue="1930" aria-label="Bankkonto" style={{ maxWidth: '5rem' }} /><button className="secondary">Redovisa följerätt</button></form>}</> : null}
            </div> :
            <form action={sellAction.bind(null, id, w.id)} className="row">
              <input name="price" placeholder="Pris inkl. moms (kr)" inputMode="decimal" required aria-label="Pris" style={{ maxWidth: '9rem' }} />
              <input name="buyer" placeholder="Köpare" maxLength={200} aria-label="Köpare" style={{ maxWidth: '9rem' }} />
              <input type="date" name="sold_on" defaultValue={today()} aria-label="Datum" />
              {w.mode !== 'artist' && <input name="eur_rate" defaultValue="11,00" inputMode="decimal" aria-label="Eurokurs" title="Eurokurs för följerätt" style={{ maxWidth: '4.5rem' }} />}
              <input name="bank_account" defaultValue="1930" inputMode="numeric" aria-label="Bankkonto" style={{ maxWidth: '5rem' }} />
              <button>Sälj</button>
            </form>}</td></tr>)}
          {!o.works.length && <tr><td colSpan={4} className="muted">Inga verk.</td></tr>}</tbody></table>
    </div>
  );
}
