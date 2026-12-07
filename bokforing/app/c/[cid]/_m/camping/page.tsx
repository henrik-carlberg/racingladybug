import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { overview } from '@/lib/services/camping';
import { bookAction, cancelAction, payAction, powerAction, recognizeAction, unitAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function Camping({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const o = await overview(company.id);
  const id = company.id, t = today();
  const bank = <input name="bank_account" defaultValue="1930" inputMode="numeric" aria-label="Bankkonto" style={{ maxWidth: '5rem' }} />;
  return (
    <div style={{ maxWidth: 1250 }}>
      <h1>Camping och stugby</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Upplåtelse av campingplats och stuga räknas som rumsuthyrning och har 12 % moms. När gästen betalar i förskott redovisas momsen direkt och resten är en skuld som intäktsförs natt för natt.
        En avbokningsavgift som behålls är ersättning för att avtalet inte fullföljs och ligger utanför momsen – momsen på förskottet återförs. El till säsongsgäster läses av på mätaren och faktureras med 25 % moms.</p>
      <div className="row small"><span>Förskott från gäster <b className="cp-deferred">{kr(o.deferred)}</b> kr</span></div>
      <h2>Bokningar</h2>
      <table className="small"><thead><tr><th>Plats</th><th>Gäst</th><th>Period</th><th className="num">Belopp</th><th></th></tr></thead>
        <tbody>{o.bookings.map((b) => <tr key={b.id} className="cp-booking" data-guest={b.guest} data-unpaid={b.unpaidSoon ? '1' : '0'}>
          <td>{b.code}</td><td>{b.guest}</td><td>{b.arrive} – {b.depart} ({b.nights} n)</td><td className="num">{kr(b.gross)}</td>
          <td>{b.cancelled_on ? <span className="muted cp-cancelled">Avbokad {b.cancelled_on}{b.fee ? `, avgift ${kr(b.fee)} kr` : ''}</span> : <div className="row">
            {b.unpaidSoon ? <span className="bad">Obetald inför ankomst</span> : null}
            {!b.paid_on ? <form action={payAction.bind(null, id, b.id)} className="row"><input type="hidden" name="date" value={t} />{bank}<button className="secondary">Betald</button></form> : <span className="good">Betald {b.paid_on}</span>}
            {b.paid_on && <span>intäktsfört <span className="cp-recognized">{kr(b.recognized)}</span> kr</span>}
            {b.earned > b.recognized && <form action={recognizeAction.bind(null, id, b.id)}><input type="hidden" name="date" value={t} /><button className="secondary">Intäktsför {kr(b.earned - b.recognized)} kr</button></form>}
            {t < b.arrive && <form action={cancelAction.bind(null, id, b.id)} className="row"><input type="hidden" name="date" value={t} />{b.paid_on && <><input name="fee" placeholder="Avgift (kr)" inputMode="decimal" aria-label="Avbokningsavgift" style={{ maxWidth: '6rem' }} />{bank}</>}<button className="secondary">Avboka</button></form>}
            {b.kind === 'season' && <form action={powerAction.bind(null, id, b.id)} className="row"><input type="hidden" name="date" value={t} />
              {b.lastReading == null ? <input name="reading_from" placeholder="Start" inputMode="numeric" required aria-label="Startställning" style={{ maxWidth: '5rem' }} /> : <span className="muted">från {b.lastReading}</span>}
              <input name="reading_to" placeholder="Mätare nu" inputMode="numeric" required aria-label="Mätarställning" style={{ maxWidth: '5rem' }} />
              <input name="kwh_price" placeholder="kr/kWh" inputMode="decimal" required aria-label="Pris per kWh" style={{ maxWidth: '5rem' }} /><button className="secondary">Fakturera el</button></form>}
            {b.power > 0 && <span className="muted">el {kr(b.power)} kr</span>}
          </div>}</td></tr>)}
          {!o.bookings.length && <tr><td colSpan={5} className="muted">Inga bokningar.</td></tr>}</tbody></table>
      <h2>Platser och stugor</h2>
      <table className="small"><thead><tr><th>Plats</th><th>Typ</th><th className="num">Pris inkl. moms</th><th>Ny bokning</th></tr></thead>
        <tbody>{o.units.map((u) => <tr key={u.id} className="cp-unit" data-code={u.code}><td><b>{u.code}</b></td><td>{u.label}</td><td className="num">{kr(u.price)}{u.kind === 'season' ? ' / säsong' : ' / natt'}</td>
          <td><form action={bookAction.bind(null, id, u.id)} className="row"><input name="guest" placeholder="Gäst" maxLength={200} required aria-label="Gäst" />
            <input type="date" name="arrive" required aria-label="Ankomst" /><input type="date" name="depart" required aria-label="Avresa" /><button className="secondary">Boka</button></form></td></tr>)}
          {!o.units.length && <tr><td colSpan={4} className="muted">Inga platser.</td></tr>}</tbody></table>
      <form action={unitAction.bind(null, id)} className="row">
        <input name="code" placeholder="Plats, t.ex. B4" maxLength={40} required aria-label="Plats" style={{ maxWidth: '8rem' }} />
        <select name="kind" aria-label="Typ"><option value="pitch">Tältplats/husvagnsplats</option><option value="cabin">Stuga</option><option value="season">Säsongsplats</option></select>
        <input name="price" placeholder="Pris inkl. moms per natt/säsong (kr)" inputMode="decimal" required aria-label="Pris" />
        <button className="secondary">Lägg till plats</button>
      </form>
    </div>
  );
}
