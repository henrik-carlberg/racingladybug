import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { overview } from '@/lib/services/bakery';
import { dayAction, deliveryAction, invoiceAction, noShowAction, orderAction, pickupAction, returnAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function Bageri({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const o = await overview(company.id);
  const id = company.id, t = today();
  const bank = <input name="bank_account" defaultValue="1930" inputMode="numeric" aria-label="Bankkonto" style={{ maxWidth: '5rem' }} />;
  return (
    <div style={{ maxWidth: 1250 }}>
      <h1>Bageri och konditori</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Bröd, bakverk och caféservering har 12 % moms, övriga varor 25 %. Grossistleveranser till butiker faktureras per kund och månad; osålt bröd som tas i retur
        dras av innan fakturan skapas. Handpenning för tårtbeställningar är ett förskott som momsbeläggs direkt och intäktsförs när tårtan hämtas – hämtas den inte behåller bageriet handpenningen.</p>
      <h2>Dagskassa</h2>
      <form action={dayAction.bind(null, id)} className="row bg-day">
        <input type="date" name="day" defaultValue={t} aria-label="Datum" />
        <input name="shop" placeholder="Butik inkl. moms (kr)" inputMode="decimal" aria-label="Butik" />
        <input name="cafe" placeholder="Café inkl. moms (kr)" inputMode="decimal" aria-label="Café" />
        <input name="other" placeholder="Övrigt 25 % (kr)" inputMode="decimal" aria-label="Övrigt" />
        {bank}<button>Bokför dagen</button>
      </form>
      <table className="small"><thead><tr><th>Dag</th><th className="num">Butik</th><th className="num">Café</th><th className="num">Övrigt</th></tr></thead>
        <tbody>{o.days.map((d) => <tr key={d.id}><td>{d.day}</td><td className="num">{kr(d.shop)}</td><td className="num">{kr(d.cafe)}</td><td className="num">{kr(d.other)}</td></tr>)}</tbody></table>
      <h2>Grossistleveranser</h2>
      <form action={deliveryAction.bind(null, id)} className="row bg-delivery">
        <input name="customer" placeholder="Butik" maxLength={200} required aria-label="Kund" />
        <input type="date" name="delivered_on" defaultValue={t} aria-label="Datum" />
        <input name="net" placeholder="Värde exkl. moms (kr)" inputMode="decimal" required aria-label="Värde" />
        <button className="secondary">Registrera leverans</button>
      </form>
      <table className="small"><thead><tr><th>Datum</th><th>Butik</th><th className="num">Levererat</th><th className="num">Retur</th><th></th></tr></thead>
        <tbody>{o.deliveries.map((d) => <tr key={d.id} className="bg-del" data-customer={d.customer}><td>{d.delivered_on}</td><td>{d.customer}</td><td className="num">{kr(d.net)}</td><td className="num">{kr(d.returned)}</td>
          <td>{d.invoice_id ? <span className="good">Fakturerad</span> : <form action={returnAction.bind(null, id, d.id)} className="row">
            <input name="returned" placeholder="Retur exkl. moms (kr)" inputMode="decimal" aria-label="Retur" style={{ maxWidth: '9rem' }} /><button className="secondary">Spara retur</button></form>}</td></tr>)}
          {!o.deliveries.length && <tr><td colSpan={5} className="muted">Inga leveranser.</td></tr>}</tbody></table>
      {o.customers.map((c) => <div key={c.customer} className="row bg-toinvoice" data-customer={c.customer}>
        <span>{c.customer}: {kr(c.net)} kr exkl. moms att fakturera</span>
        {c.periods.map((p) => <form key={p} action={invoiceAction.bind(null, id)}><input type="hidden" name="customer" value={c.customer} /><input type="hidden" name="period" value={p} /><button>Fakturera {p}</button></form>)}
      </div>)}
      <h2>Beställningar</h2>
      <form action={orderAction.bind(null, id)} className="row bg-order">
        <input name="customer" placeholder="Kund" maxLength={200} required aria-label="Kund" />
        <input name="item" placeholder="Beställning, t.ex. prinsesstårta 12 bitar" maxLength={200} required aria-label="Beställning" />
        <input type="date" name="pickup_on" defaultValue={t} aria-label="Hämtdag" />
        <input name="gross" placeholder="Pris inkl. moms (kr)" inputMode="decimal" required aria-label="Pris" />
        <input name="deposit" placeholder="Handpenning (kr)" inputMode="decimal" aria-label="Handpenning" />
        {bank}<button className="secondary">Registrera beställning</button>
      </form>
      <table className="small"><thead><tr><th>Hämtdag</th><th>Kund</th><th>Beställning</th><th className="num">Pris</th><th className="num">Handpenning</th><th></th></tr></thead>
        <tbody>{o.orders.map((x) => <tr key={x.id} className="bg-cake" data-customer={x.customer}><td>{x.pickup_on}</td><td>{x.customer}</td><td>{x.item}</td><td className="num">{kr(x.gross)}</td><td className="num">{kr(x.deposit)}</td>
          <td>{x.picked_on ? <span className="good">Hämtad {x.picked_on}</span> : x.no_show_on ? <span className="muted">Ej hämtad</span> : <div className="row">
            <form action={pickupAction.bind(null, id, x.id)} className="row"><input type="hidden" name="date" value={t} />{x.gross > x.deposit && bank}<button className="secondary">Hämtad</button></form>
            {x.noShowable && <form action={noShowAction.bind(null, id, x.id)}><input type="hidden" name="date" value={t} /><button className="secondary">Ej hämtad</button></form>}</div>}</td></tr>)}
          {!o.orders.length && <tr><td colSpan={6} className="muted">Inga beställningar.</td></tr>}</tbody></table>
    </div>
  );
}
