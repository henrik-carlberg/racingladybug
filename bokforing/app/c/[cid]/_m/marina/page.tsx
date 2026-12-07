import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { overview } from '@/lib/services/marina';
import { berthAction, depositAction, feeAction, invoiceAction, paidAction, periodizeAction, queueAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function Marina({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const sp = await searchParams;
  const t = today();
  const season = typeof sp.season === 'string' && /^\d{4}$/.test(sp.season) ? Number(sp.season) : Number(t.slice(0, 4));
  const o = await overview(company.id, season);
  const id = company.id;
  const bank = <input name="bank_account" defaultValue="1930" inputMode="numeric" aria-label="Bankkonto" style={{ maxWidth: '5rem' }} />;
  return (
    <div style={{ maxWidth: 1250 }}>
      <h1>Marina och båtplatser</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Uthyrning av båtplatser och vinterförvaring är momspliktig med 25 % – undantaget för upplåtelse av fastighet gäller inte båtplatser. Säsongsavgiften faktureras i förväg och bokförs som förutbetald intäkt,
        som sedan intäktsförs månad för månad under säsongen (sommar maj–september, vinter oktober–april). Depositioner för nyckel och el är skulder tills de betalas tillbaka.</p>
      <form className="row small" method="get"><input name="season" defaultValue={season} inputMode="numeric" aria-label="Säsong" style={{ maxWidth: '5rem' }} /><button className="secondary">Visa säsong</button></form>
      <div className="row small"><span>Förutbetalda avgifter <b className="mr-deferred">{kr(o.deferred)}</b> kr</span><span>Depositioner <b className="mr-deposits">{kr(o.deposits)}</b> kr</span></div>
      <h2>Platser säsong {season}</h2>
      <table className="small"><thead><tr><th>Plats</th><th>Typ</th><th className="num">Avgift exkl. moms</th><th>Säsong {season}</th></tr></thead>
        <tbody>{o.berths.map((b) => <tr key={b.id} className="mr-berth" data-code={b.code} data-unpaid={b.lease?.unpaidSoon ? '1' : '0'}>
          <td><b>{b.code}</b>{b.length_dm ? <span className="muted"> {(b.length_dm / 10).toFixed(1).replace('.', ',')} m</span> : null}</td><td>{b.label}</td><td className="num">{kr(b.price)}</td>
          <td>{b.lease ? <div>
              <span className="mr-tenant">{b.lease.tenant}</span> · {kr(b.lease.net + b.lease.vat + b.lease.deposit)} kr · intäktsfört <span className="mr-recognized">{kr(b.lease.recognized)}</span> kr
              {b.lease.unpaidSoon ? <span className="bad"> Obetald inför säsongen</span> : null}
              <div className="row">
                {!b.lease.paid_on ? <form action={paidAction.bind(null, id, b.lease.id)} className="row"><input type="hidden" name="date" value={t} />{bank}<button className="secondary">Betald</button></form> : <span className="good">Betald {b.lease.paid_on}</span>}
                {b.lease.earned > b.lease.recognized && <form action={periodizeAction.bind(null, id, b.lease.id)}><input type="hidden" name="date" value={t} /><button className="secondary">Intäktsför {kr(b.lease.earned - b.lease.recognized)} kr</button></form>}
                {b.lease.deposit > 0 && b.lease.paid_on && !b.lease.deposit_returned_on && <form action={depositAction.bind(null, id, b.lease.id)} className="row"><input type="hidden" name="date" value={t} />{bank}<button className="secondary">Återbetala deposition</button></form>}
              </div></div> :
            <form action={invoiceAction.bind(null, id, b.id)} className="row">
              <input type="hidden" name="season" value={season} />
              <input name="tenant" placeholder="Hyresgäst" maxLength={200} required aria-label="Hyresgäst" />
              <input name="deposit" placeholder="Deposition (kr)" inputMode="decimal" aria-label="Deposition" style={{ maxWidth: '7rem' }} />
              <input type="date" name="date" defaultValue={t} aria-label="Fakturadatum" />
              <button>Fakturera säsong</button>
            </form>}</td></tr>)}
          {!o.berths.length && <tr><td colSpan={4} className="muted">Inga platser.</td></tr>}</tbody></table>
      <form action={berthAction.bind(null, id)} className="row">
        <input name="code" placeholder="Plats, t.ex. A12" maxLength={40} required aria-label="Plats" style={{ maxWidth: '8rem' }} />
        <select name="kind" aria-label="Typ"><option value="summer">Sommarplats (maj–sep)</option><option value="winter">Vinterförvaring (okt–apr)</option></select>
        <input name="length_dm" placeholder="Längd (dm)" inputMode="numeric" aria-label="Längd i decimeter" style={{ maxWidth: '6rem' }} />
        <input name="price" placeholder="Säsongsavgift exkl. moms (kr)" inputMode="decimal" required aria-label="Säsongsavgift" />
        <button className="secondary">Lägg till plats</button>
      </form>
      <h2>Kö</h2>
      <table className="small"><thead><tr><th>Namn</th><th>I kö sedan</th><th>Köavgift</th></tr></thead>
        <tbody>{o.queue.map((q, i) => <tr key={q.id} className="mr-queue" data-name={q.name}><td>{i + 1}. {q.name}</td><td>{q.joined_on}</td>
          <td>{q.last_paid_year != null && q.last_paid_year >= Number(t.slice(0, 4)) ? <span className="good">Betald {q.last_paid_year}</span> :
            <form action={feeAction.bind(null, id, q.id)} className="row"><input name="amount" placeholder="Avgift inkl. moms" inputMode="decimal" required aria-label="Köavgift" style={{ maxWidth: '8rem' }} /><input type="hidden" name="date" value={t} />{bank}<button className="secondary">Bokför köavgift</button></form>}</td></tr>)}
          {!o.queue.length && <tr><td colSpan={3} className="muted">Ingen kö.</td></tr>}</tbody></table>
      <form action={queueAction.bind(null, id)} className="row"><input name="name" placeholder="Namn" maxLength={200} required aria-label="Namn" /><input type="date" name="joined_on" defaultValue={t} aria-label="Datum" /><button className="secondary">Ställ i kö</button></form>
    </div>
  );
}
