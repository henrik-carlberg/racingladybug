import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { overview } from '@/lib/services/driving-school';
import { refundAction, sellAction, useAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function DrivingSchool({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const o = await overview(company.id);
  const id = company.id;
  const t = today();
  return (
    <div style={{ maxWidth: 1150 }}>
      <h1>Trafikskola</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Körlektioner är momspliktiga med 25 % – trafikskoleutbildning omfattas inte av undantaget för utbildning. När eleven betalar ett paket i förskott ska momsen redovisas direkt,
        medan resten är en skuld till eleven som blir intäkt lektion för lektion. Lektioner som inte körs kan betalas tillbaka; då krediteras även momsen. Vid bokslutet är oförbrukade lektioner en skuld.</p>
      <div className="row small"><span>Skuld till elever <b className="ds-liability">{kr(o.liability)}</b> kr</span><span>Lektioner kvar <b className="ds-left">{o.lessonsLeft}</b></span></div>
      <h2>Sälj paket</h2>
      <form action={sellAction.bind(null, id)} className="card row ds-new">
        <input name="student" placeholder="Elev" maxLength={200} required aria-label="Elev" />
        <input name="lessons" placeholder="Lektioner" inputMode="numeric" required aria-label="Antal lektioner" style={{ maxWidth: '6rem' }} />
        <input name="price" placeholder="Pris inkl. moms (kr)" inputMode="decimal" required aria-label="Pris" style={{ maxWidth: '9rem' }} />
        <input type="date" name="sold_on" defaultValue={t} aria-label="Datum" />
        <input name="bank_account" defaultValue="1930" inputMode="numeric" aria-label="Bankkonto" style={{ maxWidth: '5rem' }} />
        <button>Sälj paket</button>
      </form>
      <h2>Paket</h2>
      <table className="small"><thead><tr><th>Elev</th><th>Köpt</th><th className="num">Pris</th><th className="num">Kvar</th><th className="num">Värde kvar</th><th>Åtgärd</th></tr></thead>
        <tbody>{o.packages.map((p) => <tr key={p.id} className="ds-pkg" data-student={p.student} data-stale={p.stale ? '1' : '0'}>
          <td><b>{p.student}</b>{p.stale ? <div className="bad">Inga lektioner på ett halvår</div> : null}</td>
          <td>{p.voucher_id ? <a href={`/c/${id}/verifikationer/${p.voucher_id}`}>{p.sold_on}</a> : p.sold_on}</td><td className="num">{kr(p.price)}</td>
          <td className="num ds-pkg-left">{p.left} av {p.lessons}</td><td className="num">{kr(p.value)}</td>
          <td>{p.left > 0 ? <div className="row">
            <form action={useAction.bind(null, id, p.id)} className="row"><input name="count" defaultValue="1" inputMode="numeric" aria-label="Antal" style={{ maxWidth: '3rem' }} /><input type="hidden" name="date" value={t} /><button className="secondary">Kör lektion</button></form>
            <form action={refundAction.bind(null, id, p.id)} className="row"><input name="count" defaultValue={p.left} inputMode="numeric" aria-label="Antal att återbetala" style={{ maxWidth: '3rem' }} /><input type="hidden" name="date" value={t} /><input name="bank_account" defaultValue="1930" aria-label="Bankkonto" style={{ maxWidth: '5rem' }} /><button className="secondary">Återbetala</button></form>
          </div> : <span className="muted">Förbrukat</span>}</td></tr>)}
          {!o.packages.length && <tr><td colSpan={6} className="muted">Inga paket.</td></tr>}</tbody></table>
    </div>
  );
}
