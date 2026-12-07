import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { overview } from '@/lib/services/auction-house';
import { consignAction, returnAction, sellAction, settleAction } from './actions';

export const dynamic = 'force-dynamic';
const STATUS = { consigned: 'Inlämnad', sold: 'Såld', returned: 'Återlämnad' } as const;
const pc = (n: number) => String(n).replace('.', ',');

export default async function AuctionHouse({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const o = await overview(company.id);
  const id = company.id;
  const t = today();
  const bank = <input name="bank_account" defaultValue="1930" inputMode="numeric" aria-label="Bankkonto" style={{ maxWidth: '5rem' }} />;
  return (
    <div style={{ maxWidth: 1250 }}>
      <h1>Auktionsfirma</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Auktionsfirman förmedlar i inlämnarens namn: köparen betalar klubbat pris plus köparprovision, och inlämnaren får klubbat pris minus säljarprovision. Båda provisionerna är firmans intäkter med 25 % moms
        (procentsatserna avser belopp inklusive moms). Inlämnarens del är en skuld tills avräkningsnotan betalas. För konst av en upphovsman som lever eller dog för mindre än 70 år sedan dras följerätt av från inlämnarens del.
        Säljer ni i eget namn med vinstmarginalbeskattning, använd i stället bilhandel eller konsthandel.</p>
      <p className="small">Skuld till inlämnare <b className="au-debt">{kr(o.debt)}</b> kr</p>
      <h2>Lämna in föremål</h2>
      <form action={consignAction.bind(null, id)} className="card row au-new">
        <input name="lot" placeholder="Ropnr" maxLength={40} required aria-label="Ropnummer" style={{ maxWidth: '5rem' }} />
        <input name="title" placeholder="Föremål" maxLength={200} required aria-label="Föremål" />
        <input name="consignor" placeholder="Inlämnare" maxLength={200} required aria-label="Inlämnare" />
        <input name="reserve" placeholder="Utrop (kr)" inputMode="decimal" aria-label="Utropspris" style={{ maxWidth: '6rem' }} />
        <label className="small">Säljarprov. %<input name="seller_pct" defaultValue="15" inputMode="decimal" style={{ maxWidth: '4rem' }} /></label>
        <label className="small">Köparprov. %<input name="buyer_pct" defaultValue="25" inputMode="decimal" style={{ maxWidth: '4rem' }} /></label>
        <label className="small"><input type="checkbox" name="art" /> Konst</label>
        <label className="small"><input type="checkbox" name="protected" defaultChecked /> Upphovsrätten gäller</label>
        <input type="date" name="consigned_on" defaultValue={t} aria-label="Datum" />
        <button>Lämna in</button>
      </form>
      <h2>Föremål</h2>
      <table className="small"><thead><tr><th>Rop</th><th>Föremål</th><th>Inlämnare</th><th>Status</th><th>Åtgärd</th></tr></thead>
        <tbody>{o.lots.map((l) => <tr key={l.id} className="au-lot" data-lot={l.lot} data-late={l.late ? '1' : '0'}>
          <td>{l.lot}</td><td><b>{l.title}</b><div className="muted">utrop {kr(l.reserve)} kr · säljare {pc(l.seller_pct)} % · köpare {pc(l.buyer_pct)} %{l.art ? ' · konst' : ''}</div></td><td>{l.consignor}</td>
          <td className="au-status">{STATUS[l.status]}{l.status === 'sold' ? <div className="au-note">
              Klubbat {kr(l.hammer)} kr · säljarprovision {kr(l.commission)} kr{l.resale_right ? ` · följerätt ${kr(l.resale_right)} kr` : ''} · till inlämnaren <span className="au-share">{kr(l.consignor_share)}</span> kr
            </div> : null}{l.late ? <div className="bad">Avräkningen är försenad</div> : null}</td>
          <td>{l.status === 'consigned' ? <div className="row">
              <form action={sellAction.bind(null, id, l.id)} className="row"><input name="hammer" placeholder="Klubbat (kr)" inputMode="decimal" required aria-label="Klubbat pris" style={{ maxWidth: '7rem' }} /><input name="buyer" placeholder="Köpare" maxLength={200} aria-label="Köpare" style={{ maxWidth: '7rem' }} /><input type="hidden" name="sold_on" value={t} />{bank}<button>Klubba</button></form>
              <form action={returnAction.bind(null, id, l.id)}><input type="hidden" name="date" value={t} /><button className="secondary">Återlämna</button></form>
            </div> : l.status === 'sold' && !l.settled_on ? <form action={settleAction.bind(null, id, l.id)} className="row"><input type="hidden" name="date" value={t} />{bank}<button className="secondary">Betala avräkning</button></form>
            : l.settled_on ? <span className="good">Avräknad {l.settled_on}</span> : <span className="muted">{l.returned_on}</span>}</td></tr>)}
          {!o.lots.length && <tr><td colSpan={5} className="muted">Inga föremål.</td></tr>}</tbody></table>
    </div>
  );
}
