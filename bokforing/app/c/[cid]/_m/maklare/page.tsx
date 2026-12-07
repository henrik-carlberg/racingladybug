import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { overview } from '@/lib/services/realtor';
import { cancelAction, closeAction, listingAction, sellAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function Maklare({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const o = await overview(company.id);
  const id = company.id, t = today();
  return (
    <div style={{ maxWidth: 1250 }}>
      <h1>Fastighetsmäklare</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Köparens handpenning sätts in på klientmedelskontot och tillhör säljaren – den bokförs aldrig som intäkt. På tillträdesdagen faktureras provisionen och vidarefakturerad
        marknadsföring med 25 % moms. Om säljaren godkänt kvittning dras fakturan från handpenningen och resten betalas ut till säljaren.</p>
      <div className="row small"><span>Klientmedel (handpenningar) <b className="rm-client">{kr(o.clientFunds)}</b> kr</span></div>
      <form action={listingAction.bind(null, id)} className="row rm-new">
        <input name="seller" placeholder="Säljare" maxLength={200} required aria-label="Säljare" />
        <input name="address" placeholder="Adress" maxLength={200} required aria-label="Adress" />
        <input name="commission_pct" placeholder="Provision %" inputMode="decimal" aria-label="Provision i procent" style={{ maxWidth: '7rem' }} />
        <input name="commission_fixed" placeholder="eller fast arvode exkl. moms (kr)" inputMode="decimal" aria-label="Fast arvode" />
        <input name="ads" placeholder="Marknadsföring exkl. moms (kr)" inputMode="decimal" aria-label="Marknadsföring" />
        <button>Registrera uppdrag</button>
      </form>
      {o.listings.map((l) => <section key={l.id} className="card rm-listing" data-address={l.address} style={{ marginTop: '1rem' }}>
        <div className="row"><b>{l.address}</b><span>{l.seller}</span><span className="muted">{l.commission_pct != null ? `${String(l.commission_pct).replace('.', ',')} % provision` : `fast arvode ${kr(l.commission_fixed ?? 0)} kr`}</span>
          {l.ads > 0 && <span className="muted">marknadsföring {kr(l.ads)} kr</span>}</div>
        {l.cancelled_on ? <span className="muted">Avbrutet {l.cancelled_on}</span> : l.closed_on ? <span className="good">Tillträde och provision {l.closed_on}</span> : !l.sold_on ? <div className="row">
          <form action={sellAction.bind(null, id, l.id)} className="row rm-sell">
            <input name="price" placeholder="Köpeskilling (kr)" inputMode="decimal" required aria-label="Köpeskilling" />
            <input name="deposit" placeholder="Handpenning (kr)" inputMode="decimal" aria-label="Handpenning" />
            <input type="date" name="sold_on" defaultValue={t} aria-label="Kontraktsdag" />
            <input type="date" name="access_on" defaultValue={t} aria-label="Tillträdesdag" />
            <button>Kontrakt skrivet</button></form>
          <form action={cancelAction.bind(null, id, l.id)}><input type="hidden" name="date" value={t} /><button className="secondary">Avbryt uppdrag</button></form></div>
          : <div className="row">
            <span>Såld {l.sold_on} för {kr(l.price ?? 0)} kr, handpenning {kr(l.deposit)} kr, tillträde {l.access_on}{l.commission != null && <> – provision <b className="rm-commission">{kr(l.commission)}</b> kr exkl. moms</>}</span>
            {l.overdue && <span className="bad">Tillträdet har passerat utan provisionsfaktura</span>}
            {l.closable && <form action={closeAction.bind(null, id, l.id)} className="row rm-close">
              <label className="row"><input type="checkbox" name="set_off" /> Kvitta mot handpenningen</label>
              <input type="hidden" name="date" value={t} /><input name="bank_account" defaultValue="1930" inputMode="numeric" aria-label="Bankkonto" style={{ maxWidth: '5rem' }} />
              <button>Tillträde – fakturera provision</button></form>}
            <form action={cancelAction.bind(null, id, l.id)}><input type="hidden" name="date" value={t} /><button className="secondary">Köpet går åter</button></form></div>}
      </section>)}
      {!o.listings.length && <p className="muted">Inga uppdrag.</p>}
    </div>
  );
}
