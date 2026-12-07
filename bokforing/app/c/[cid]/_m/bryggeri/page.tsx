import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { overview } from '@/lib/services/brewery';
import { YIELD_WARN_PCT } from '@/lib/brewery';
import { batchAction, costAction, packageAction, pantAction, saleAction, taxAction } from './actions';

export const dynamic = 'force-dynamic';
const pct = (abv: number) => `${(abv / 10).toFixed(1).replace('.', ',')} %`;
const l = (v: number) => String(v).replace('.', ',');

export default async function Bryggeri({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const o = await overview(company.id);
  const id = company.id, t = today();
  const bank = <input name="bank_account" defaultValue="1930" inputMode="numeric" aria-label="Bankkonto" style={{ maxWidth: '5rem' }} />;
  return (
    <div style={{ maxWidth: 1250 }}>
      <h1>Bryggeri</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Malt, humle, jäst och tappning samlas på batchen som pågående tillverkning och flyttas till lager när ölet tappas. Svinn över {YIELD_WARN_PCT} % av planerad volym och
        osålt öl efter bäst före-datum markeras. Försäljning har 25 % moms och pant redovisas som skuld till Returpack. Alkoholskatt tas ut på öl över 2,8 volymprocent.</p>
      <h2>Batcher</h2>
      <form action={batchAction.bind(null, id)} className="row br-new">
        <input name="name" placeholder="Batch" maxLength={120} required aria-label="Batch" />
        <input name="style" placeholder="Ölsort" maxLength={120} aria-label="Ölsort" />
        <input name="abv" placeholder="Alkoholhalt (%)" inputMode="decimal" required aria-label="Alkoholhalt" style={{ maxWidth: '8rem' }} />
        <input name="planned_liters" placeholder="Planerad volym (liter)" inputMode="decimal" required aria-label="Planerad volym" />
        <button>Ny batch</button>
      </form>
      {o.batches.map((b) => <div key={b.id} className="card br-batch" data-batch={b.name} style={{ marginBottom: '1rem' }}>
        <h3>{b.name} <span className="muted small">{b.style} · {pct(b.abv)} · planerat {l(b.planned_liters)} l</span></h3>
        <p className="small">Kostnad {kr(b.cost)} kr{b.produced_liters != null && <> · tappat {l(b.produced_liters)} l {b.packaged_on} · kvar <span className="br-left">{l(b.left)}</span> l · bäst före {b.best_before}</>}
          {b.highLoss && <span className="bad"> Svinn {l(b.loss)} %</span>}{b.expired && <span className="bad"> Bäst före har passerat</span>}</p>
        {!b.packaged_on ? <>
          <form action={costAction.bind(null, id, b.id)} className="row br-cost">
            <input name="description" placeholder="Råvara eller tjänst" maxLength={200} required aria-label="Beskrivning" />
            <input name="gross" placeholder="Belopp inkl. moms (kr)" inputMode="decimal" required aria-label="Belopp" />
            <select name="vat_rate" defaultValue="25" aria-label="Momssats"><option value="25">25 %</option><option value="12">12 %</option><option value="6">6 %</option><option value="0">0 %</option></select>
            <input type="date" name="day" defaultValue={t} aria-label="Datum" />{bank}<button className="secondary">Lägg till kostnad</button>
          </form>
          <form action={packageAction.bind(null, id, b.id)} className="row br-package">
            <input name="produced_liters" placeholder="Tappad volym (liter)" inputMode="decimal" required aria-label="Tappad volym" />
            <input type="date" name="day" defaultValue={t} aria-label="Tappningsdatum" />
            <label className="small">Bäst före <input type="date" name="best_before" required aria-label="Bäst före" /></label>
            <button className="secondary">Tappa</button>
          </form></>
          : b.left > 0 && <form action={saleAction.bind(null, id, b.id)} className="row br-sale">
            <input name="customer" placeholder="Kund" maxLength={200} required aria-label="Kund" />
            <input name="liters" placeholder="Liter" inputMode="decimal" required aria-label="Liter" style={{ maxWidth: '6rem' }} />
            <input name="beer_net" placeholder="Pris exkl. moms (kr)" inputMode="decimal" required aria-label="Pris exkl. moms" />
            <input name="units" defaultValue="0" inputMode="numeric" aria-label="Förpackningar med pant" style={{ maxWidth: '6rem' }} />
            <input name="pant_each" placeholder="Pant/st (kr)" inputMode="decimal" aria-label="Pant per förpackning" style={{ maxWidth: '7rem' }} />
            <input type="date" name="day" defaultValue={t} aria-label="Fakturadatum" /><button className="secondary">Sälj</button>
          </form>}
      </div>)}
      {!o.batches.length && <p className="muted">Inga batcher.</p>}
      <h2>Försäljning</h2>
      <table className="small"><thead><tr><th>Dag</th><th>Batch</th><th>Kund</th><th className="num">Liter</th><th className="num">Öl exkl. moms</th><th className="num">Pant</th></tr></thead>
        <tbody>{o.sales.map((s) => <tr key={s.id}><td>{s.day}</td><td>{s.batch}</td><td>{s.customer}</td><td className="num">{l(s.liters)}</td><td className="num">{kr(s.beer_net)}</td><td className="num">{kr(s.pant_net)}</td></tr>)}</tbody></table>
      <h2>Alkoholskatt</h2>
      <form action={taxAction.bind(null, id)} className="row br-tax">
        <input name="period" defaultValue={o.period} aria-label="Period" style={{ maxWidth: '7rem' }} />
        <input name="rate" defaultValue={o.lastRate ? (o.lastRate / 100).toFixed(2).replace('.', ',') : ''} placeholder="Kr per volymprocent och liter" inputMode="decimal" required aria-label="Skattesats" />
        <button>Deklarera månaden</button>
      </form>
      <p className="small muted">Ange skattesatsen som gäller för perioden enligt Skatteverket. Deklarationen räknar på öl som fakturerats under månaden.</p>
      <table className="small"><thead><tr><th>Period</th><th className="num">Underlag (liter × %)</th><th className="num">Skatt</th></tr></thead>
        <tbody>{o.returns.map((r) => <tr key={r.period} className="br-return"><td>{r.period}</td><td className="num">{l(r.basis)}</td><td className="num">{kr(r.tax)}</td></tr>)}</tbody></table>
      <h2>Pant</h2>
      <p className="small">Pantskuld till Returpack: <strong className="br-pant">{kr(o.pantLiability)}</strong> kr</p>
      <form action={pantAction.bind(null, id)} className="row br-settle">
        <input name="net" placeholder="Pant exkl. moms (kr)" inputMode="decimal" required aria-label="Pant exkl. moms" />
        <input type="date" name="day" defaultValue={t} aria-label="Datum" />{bank}<button>Betala Returpack</button>
      </form>
    </div>
  );
}
