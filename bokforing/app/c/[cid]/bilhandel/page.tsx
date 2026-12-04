import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { LONG_STOCK_DAYS } from '@/lib/car-dealer';
import { overview } from '@/lib/services/car-dealer';
import { buyAction, costAction, sellAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function CarDealer({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const o = await overview(company.id);
  const id = company.id;
  return (
    <div style={{ maxWidth: 1150 }}>
      <h1>Bilhandel</h1>
      <Flash searchParams={searchParams} />
      <p className="small">En bil som köpts in utan moms, till exempel från en privatperson, säljs med vinstmarginalbeskattning (VMB): momsen är 20 % av marginalen mellan försäljnings- och inköpspris, och blir marginalen negativ blir det ingen moms.
        En momsbil har köpts in med avdragsgill moms och säljs med 25 % moms på hela priset. Kostnader för att iordningställa bilen ger avdrag för ingående moms men räknas inte in i VMB-marginalen.</p>
      <div className="row small"><span>I lager: <b className="cd-stock">{o.stockCount}</b> bilar för {kr(o.stockValue)} kr</span>{o.longCount > 0 && <span className="bad cd-long">{o.longCount} bilar har stått mer än {LONG_STOCK_DAYS} dagar</span>}</div>
      <table className="small"><thead><tr><th>Bil</th><th>Typ</th><th className="num">Inköp</th><th className="num">Kostnader</th><th className="num">Dagar</th><th>Försäljning</th></tr></thead>
        <tbody>{o.cars.map((c) => <tr key={c.id} className="cd-car" data-regno={c.regno} data-long={c.long ? '1' : '0'}>
          <td>{c.voucher_id ? <a href={`/c/${id}/verifikationer/${c.voucher_id}`}>{c.regno}</a> : c.regno}<div className="muted">{c.model}{c.trade_in ? ', inbytesbil' : ''}</div></td>
          <td>{c.label}</td><td className="num">{kr(c.purchase)}{c.purchase_vat ? <div className="muted">moms {kr(c.purchase_vat)}</div> : null}</td>
          <td className="num">{kr(c.costSum)}{!c.sold_on && <details className="small"><summary>Lägg till</summary><form action={costAction.bind(null, id, c.id)}>
            <input name="description" placeholder="Kostnad" maxLength={200} aria-label="Kostnad" required /><input name="net" inputMode="decimal" placeholder="Belopp utan moms" aria-label="Belopp utan moms" required />
            <input name="vat" inputMode="decimal" placeholder="Moms" aria-label="Moms" /><input type="date" name="spent_on" defaultValue={today()} aria-label="Datum" />
            <input name="bank_account" defaultValue="1930" inputMode="numeric" aria-label="Bankkonto" /><button className="secondary">Bokför kostnad</button></form></details>}</td>
          <td className={c.long ? 'num bad' : 'num'}>{c.days}</td>
          <td>{c.sold_on ? <div className="cd-sold">{c.sold_on} till {c.buyer}: {kr(c.price ?? 0)} kr, moms {kr(c.sale_vat ?? 0)} kr<div className={(c.profit ?? 0) >= 0 ? 'good' : 'bad'}>Resultat <span className="cd-profit">{kr(c.profit ?? 0)}</span> kr</div></div>
            : <form action={sellAction.bind(null, id, c.id)} className="row"><input name="buyer" placeholder="Köpare" maxLength={200} aria-label="Köpare" required />
              <input name="price" inputMode="decimal" placeholder="Pris inkl. moms" aria-label="Pris inkl. moms" required style={{ maxWidth: '7rem' }} />
              <input type="date" name="sold_on" defaultValue={today()} aria-label="Såld" /><input name="bank_account" defaultValue="1930" inputMode="numeric" aria-label="Bankkonto" style={{ maxWidth: '4.5rem' }} />
              <button className="secondary">Sälj</button></form>}</td></tr>)}
          {!o.cars.length && <tr><td colSpan={6} className="muted">Inga bilar.</td></tr>}</tbody></table>
      <h2>Köp in bil</h2>
      <form action={buyAction.bind(null, id)} className="card row">
        <label>Reg.nr<input name="regno" maxLength={10} required style={{ maxWidth: '7rem' }} /></label>
        <label>Modell<input name="model" maxLength={100} required /></label>
        <label>Typ<select name="scheme"><option value="vmb">VMB-bil (köpt utan moms)</option><option value="vat">Momsbil</option></select></label>
        <label>Inköpspris utan moms (kr)<input name="purchase" inputMode="decimal" required /></label>
        <label>Moms (momsbil)<input name="purchase_vat" inputMode="decimal" placeholder="25 % om tomt" /></label>
        <label>Inköpt<input type="date" name="bought_on" defaultValue={today()} required /></label>
        <label>Bankkonto<input name="bank_account" defaultValue="1930" inputMode="numeric" style={{ maxWidth: '5rem' }} /></label>
        <label className="row small"><input type="checkbox" name="trade_in" /> Inbytesbil</label>
        <button>Köp in</button>
      </form>
    </div>
  );
}
