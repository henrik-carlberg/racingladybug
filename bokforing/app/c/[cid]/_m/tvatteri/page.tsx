import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { overview } from '@/lib/services/laundry';
import { forfeitAction, pickupAction, readyAction, receiveAction, rentalAction, rentalInvoiceAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function Tvatteri({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const o = await overview(company.id);
  const id = company.id, t = today();
  const bank = <input name="bank_account" defaultValue="1930" inputMode="numeric" aria-label="Bankkonto" style={{ maxWidth: '5rem' }} />;
  return (
    <div style={{ maxWidth: 1250 }}>
      <h1>Tvätteri och textilservice</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Tvätt och kemtvätt har 25 % moms. Betalar kunden vid inlämning är det ett förskott: momsen redovisas direkt och resten intäktsförs när plaggen hämtas. Plagg som inte hämtats inom 90 dagar efter att de blivit klara
        får enligt villkoren tas om hand, och ett förskott intäktsförs då. Hyrtextil som arbetskläder och mattor faktureras per månad; själva textilierna redovisas som inventarier i anläggningsregistret.</p>
      <div className="row small"><span>Förskott för ej hämtade ordrar <b className="tv-deferred">{kr(o.deferred)}</b> kr</span></div>
      <h2>Ordrar</h2>
      <form action={receiveAction.bind(null, id)} className="row tv-new">
        <input name="ticket" placeholder="Lappnummer" maxLength={40} required aria-label="Lappnummer" style={{ maxWidth: '7rem' }} />
        <input name="customer" placeholder="Kund" maxLength={200} required aria-label="Kund" />
        <input type="date" name="received_on" defaultValue={t} aria-label="Datum" />
        <input name="gross" placeholder="Pris inkl. moms (kr)" inputMode="decimal" required aria-label="Pris" />
        <label className="row"><input type="checkbox" name="prepay" /> Betald vid inlämning</label>
        {bank}<button>Ta emot</button>
      </form>
      <table className="small"><thead><tr><th>Lapp</th><th>Kund</th><th>Inlämnad</th><th className="num">Pris</th><th></th></tr></thead>
        <tbody>{o.orders.map((x) => <tr key={x.id} className="tv-order" data-ticket={x.ticket} data-waiting={x.waiting ? '1' : '0'}>
          <td>{x.ticket}</td><td>{x.customer}</td><td>{x.received_on}</td><td className="num">{kr(x.gross)}{x.prepaid_on ? <span className="muted"> förskott</span> : null}</td>
          <td>{x.picked_on ? <span className="good">Hämtad {x.picked_on}</span> : x.forfeited_on ? <span className="muted tv-forfeited">Ej uthämtad {x.forfeited_on}</span> : <div className="row">
            {!x.ready_on ? <form action={readyAction.bind(null, id, x.id)}><input type="hidden" name="date" value={t} /><button className="secondary">Klar</button></form> : <>
              <span>Klar {x.ready_on}</span>
              <form action={pickupAction.bind(null, id, x.id)} className="row"><input type="hidden" name="date" value={t} />{!x.prepaid_on && bank}<button className="secondary">Hämtad</button></form>
              {x.forfeitable && <form action={forfeitAction.bind(null, id, x.id)}><input type="hidden" name="date" value={t} /><button className="secondary">Ej uthämtad</button></form>}</>}
          </div>}</td></tr>)}
          {!o.orders.length && <tr><td colSpan={5} className="muted">Inga ordrar.</td></tr>}</tbody></table>
      <h2>Hyrtextil</h2>
      <table className="small"><thead><tr><th>Kund</th><th>Textilier</th><th className="num">Per månad exkl. moms</th><th></th></tr></thead>
        <tbody>{o.rentals.map((r) => <tr key={r.id} className="tv-rental" data-customer={r.customer}><td>{r.customer}</td><td>{r.items}</td><td className="num">{kr(r.monthly)}</td>
          <td>{r.prevInvoiced ? <span className="good">{r.prev} fakturerad</span> : r.canInvoicePrev && <form action={rentalInvoiceAction.bind(null, id, r.id)}><input type="hidden" name="period" value={r.prev} /><button className="secondary">Fakturera {r.prev}</button></form>}</td></tr>)}
          {!o.rentals.length && <tr><td colSpan={4} className="muted">Inga avtal.</td></tr>}</tbody></table>
      <form action={rentalAction.bind(null, id)} className="row tv-rentalnew">
        <input name="customer" placeholder="Kund" maxLength={200} required aria-label="Kund" />
        <input name="items" placeholder="Textilier, t.ex. 20 arbetsjackor" maxLength={300} required aria-label="Textilier" />
        <input name="monthly" placeholder="Per månad exkl. moms (kr)" inputMode="decimal" required aria-label="Månadspris" />
        <input type="date" name="start_on" defaultValue={t} aria-label="Startdatum" />
        <button className="secondary">Lägg till avtal</button>
      </form>
    </div>
  );
}
