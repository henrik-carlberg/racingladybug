import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { overview } from '@/lib/services/florist';
import { WASTE_WARN_PCT } from '@/lib/florist';
import { dayAction, networkAction, settleAction, wasteAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function Blomster({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const o = await overview(company.id);
  const id = company.id, t = today();
  const bank = <input name="bank_account" defaultValue="1930" inputMode="numeric" aria-label="Bankkonto" style={{ maxWidth: '5rem' }} />;
  return (
    <div style={{ maxWidth: 1250 }}>
      <h1>Blomsterbutik</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Blommor, växter och binderier har 25 % moms; begravnings- och bröllopsbinderier följs upp på eget konto. En förmedlad order som en annan butik i nätverket levererar ger
        bara provisionen som intäkt – resten är en skuld till nätverket. En order vi levererar åt nätverket är vår försäljning med en fordran på nätverket. Varje månad avräknas skuld mot fordran.
        Svinn skrivs av från lagret; över {WASTE_WARN_PCT} % av försäljningen är en varningssignal.</p>
      <div className="row small"><span>Svinn {o.month.period}: <b className={`bl-share${o.month.warn ? ' bad' : ''}`}>{String(o.month.share).replace('.', ',')} %</b> av försäljningen ({kr(o.month.waste)} kr av {kr(o.month.salesNet)} kr)</span>
        {o.month.warn && <span className="bad bl-warn">Svinnet är över {WASTE_WARN_PCT} %</span>}</div>
      <h2>Dagskassa</h2>
      <form action={dayAction.bind(null, id)} className="row bl-day">
        <input type="date" name="day" defaultValue={t} aria-label="Datum" />
        <input name="store" placeholder="Butik inkl. moms (kr)" inputMode="decimal" aria-label="Butik" />
        <input name="arrangement" placeholder="Binderier inkl. moms (kr)" inputMode="decimal" aria-label="Binderier" />
        {bank}<button>Bokför dagen</button>
      </form>
      <table className="small"><thead><tr><th>Dag</th><th className="num">Butik</th><th className="num">Binderier</th></tr></thead>
        <tbody>{o.days.map((d) => <tr key={d.id}><td>{d.day}</td><td className="num">{kr(d.store)}</td><td className="num">{kr(d.arrangement)}</td></tr>)}</tbody></table>
      <h2>Blomsternätverk</h2>
      <form action={networkAction.bind(null, id)} className="row bl-net">
        <select name="kind" aria-label="Riktning"><option value="out">Förmedlad – annan butik levererar</option><option value="in">Levererad åt nätverket</option></select>
        <input name="ref" placeholder="Ordernummer" maxLength={40} required aria-label="Ordernummer" style={{ maxWidth: '8rem' }} />
        <input name="recipient" placeholder="Mottagare" maxLength={200} required aria-label="Mottagare" />
        <input type="date" name="order_on" defaultValue={t} aria-label="Datum" />
        <input name="gross" placeholder="Belopp inkl. moms (kr)" inputMode="decimal" required aria-label="Belopp" />
        <input name="commission" placeholder="Vår provision (kr)" inputMode="decimal" aria-label="Provision" />
        {bank}<button className="secondary">Bokför order</button>
      </form>
      <table className="small"><thead><tr><th>Order</th><th>Riktning</th><th>Mottagare</th><th>Datum</th><th className="num">Belopp</th><th className="num">Provision</th><th></th></tr></thead>
        <tbody>{o.orders.map((x) => <tr key={x.id} className="bl-order" data-ref={x.ref}><td>{x.ref}</td><td>{x.kind === 'out' ? 'Förmedlad' : 'Levererad'}</td><td>{x.recipient}</td><td>{x.order_on}</td>
          <td className="num">{kr(x.gross)}</td><td className="num">{x.commission ? kr(x.commission) : ''}</td><td>{x.settlement_id ? <span className="good">Avräknad</span> : <span className="muted">Öppen</span>}</td></tr>)}
          {!o.orders.length && <tr><td colSpan={7} className="muted">Inga nätverksordrar.</td></tr>}</tbody></table>
      {o.toSettle.settled ? <p className="good small">{o.prev} är avräknad.</p> : o.toSettle.count > 0 && <form action={settleAction.bind(null, id)} className="row bl-settle">
        <span>Avräkna {o.prev}: skuld {kr(o.toSettle.debt)} kr, fordran {kr(o.toSettle.receivable)} kr</span>
        <input type="hidden" name="period" value={o.prev} />
        <input name="fee" placeholder="Nätverkets avgift (kr)" inputMode="decimal" aria-label="Avgift" />
        {bank}<button>Bokför avräkning</button></form>}
      <h2>Svinn</h2>
      <form action={wasteAction.bind(null, id)} className="row bl-waste">
        <input type="date" name="day" defaultValue={t} aria-label="Datum" />
        <input name="cost" placeholder="Inköpsvärde (kr)" inputMode="decimal" required aria-label="Inköpsvärde" />
        <input name="note" placeholder="Anteckning" maxLength={200} aria-label="Anteckning" />
        <button className="secondary">Bokför svinn</button>
      </form>
      <table className="small"><tbody>{o.waste.map((w) => <tr key={w.id}><td>{w.day}</td><td>{w.note}</td><td className="num">{kr(w.cost)}</td></tr>)}</tbody></table>
    </div>
  );
}
