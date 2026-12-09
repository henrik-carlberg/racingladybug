import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { overview } from '@/lib/services/experience';
import { bookAction, cancelAction, expireAction, packAction, playAction, roomAction, voucherAction } from './actions';

export const dynamic = 'force-dynamic';
const STATUS: Record<string, string> = { booked: 'Bokad', played: 'Spelad', cancelled: 'Avbokad' };

export default async function Experiences({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const o = await overview(company.id);
  const id = company.id, t = today();
  const bank = <input name="bank_account" defaultValue="1930" inputMode="numeric" aria-label="Bankkonto" style={{ maxWidth: '5rem' }} />;
  return (
    <div style={{ maxWidth: 1300 }}>
      <h1>Escape room och upplevelser</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Bokningar betalas i förskott med 25 % moms och intäktsförs när gruppen spelat. Vid avbokning behålls avgiften och resten återbetalas. Presentkort gäller bara upplevelser,
        så momsen redovisas när kortet säljs; kvarvarande värde intäktsförs när kortet gått ut efter 12 månader. Företagspaket delas på aktivitet (25 %) och mat (12 %).</p>
      <h2>Rum</h2>
      <form action={roomAction.bind(null, id)} className="row ex-room">
        <input name="name" placeholder="Rum" maxLength={100} required aria-label="Rum" /><input name="slots_per_week" placeholder="Pass per vecka" inputMode="numeric" required aria-label="Pass per vecka" /><button>Lägg till</button>
      </form>
      {o.rooms.length > 0 && <table><thead><tr><th>Rum</th><th className="num">Pass per vecka</th><th className="num">Spelade denna månad</th><th className="num">Beläggning</th><th className="num">Avbokade</th><th className="num">Intäkt</th></tr></thead>
        <tbody>{o.rooms.map((r) => <tr key={r.id} className="ex-room-row" data-name={r.name}><td>{r.name}</td><td className="num">{r.slots_per_week}</td><td className="num">{r.played}</td>
          <td className="num ex-util">{r.utilisation} %</td><td className="num">{r.cancelled}</td><td className="num">{kr(r.revenue)}</td></tr>)}</tbody></table>}
      {o.rooms.length > 0 && <>
        <h2>Bokning</h2>
        <form action={bookAction.bind(null, id)} className="row ex-book">
          <select name="room_id" aria-label="Rum">{o.rooms.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select>
          <input type="date" name="day" defaultValue={t} aria-label="Speldag" /><input name="slot" placeholder="TT:MM" maxLength={5} required aria-label="Tid" style={{ maxWidth: '5rem' }} />
          <input name="customer" placeholder="Kund" maxLength={200} required aria-label="Kund" /><input name="players" placeholder="Spelare" inputMode="numeric" required aria-label="Spelare" style={{ maxWidth: '5rem' }} />
          <input name="gross" placeholder="Pris inkl. moms" inputMode="decimal" required aria-label="Pris" /><input name="code" placeholder="Presentkort" maxLength={20} aria-label="Presentkortskod" style={{ maxWidth: '8rem' }} />
          <label className="small">Betald <input type="date" name="paid_on" defaultValue={t} aria-label="Betald" /></label>{bank}<button>Boka</button>
        </form>
      </>}
      {o.bookings.length > 0 && <table><thead><tr><th>Dag</th><th>Tid</th><th>Rum</th><th>Kund</th><th className="num">Spelare</th><th className="num">Pris</th><th>Status</th><th></th></tr></thead>
        <tbody>{o.bookings.map((b) => <tr key={b.id} className="ex-booking-row" data-customer={b.customer} data-status={b.status} data-due={b.due ? '1' : '0'}><td>{b.day}</td><td>{b.slot}</td><td>{b.room}</td><td>{b.customer}{b.voucher && <span className="muted small"> presentkort</span>}</td>
          <td className="num">{b.players}</td><td className="num">{kr(b.gross)}</td><td>{STATUS[b.status]}</td>
          <td>{b.status === 'booked' && <>{b.day <= t && <form action={playAction.bind(null, id, b.id)} className="ex-play" style={{ display: 'inline' }}><button className="small">Spelat</button></form>}
            <form action={cancelAction.bind(null, id, b.id)} className="row ex-cancel" style={{ display: 'inline-flex' }}><input name="fee" placeholder="Avgift" inputMode="decimal" aria-label="Avbokningsavgift" style={{ maxWidth: '6rem' }} />
              <input type="hidden" name="bank_account" value="1930" /><button className="small">Avboka</button></form></>}</td></tr>)}</tbody></table>}
      <h2>Presentkort</h2>
      <form action={voucherAction.bind(null, id)} className="row ex-voucher">
        <input name="gross" placeholder="Värde inkl. moms" inputMode="decimal" required aria-label="Värde" /><label className="small">Såld <input type="date" name="sold_on" defaultValue={t} aria-label="Såld" /></label>{bank}<button>Sälj presentkort</button>
      </form>
      {o.vouchers.length > 0 && <table className="small"><thead><tr><th>Kod</th><th>Såld</th><th>Går ut</th><th className="num">Värde</th><th className="num">Kvar</th><th></th></tr></thead>
        <tbody>{o.vouchers.map((v) => <tr key={v.id} className="ex-voucher-row" data-code={v.code} data-overdue={v.overdue ? '1' : '0'}><td className="ex-code">{v.code}</td><td>{v.sold_on}</td><td>{v.expired_on ? `Utgånget ${v.expired_on}` : v.expires}</td>
          <td className="num">{kr(v.gross)}</td><td className="num ex-left">{kr(v.left_gross)}</td>
          <td>{v.overdue && <form action={expireAction.bind(null, id, v.id)} className="ex-expire"><button className="small">Avsluta utgånget</button></form>}</td></tr>)}</tbody></table>}
      <h2>Företagspaket</h2>
      <form action={packAction.bind(null, id)} className="row ex-pack">
        <input name="customer" placeholder="Företag" maxLength={200} required aria-label="Företag" /><input name="activity" placeholder="Aktivitet inkl. moms (25 %)" inputMode="decimal" aria-label="Aktivitet" />
        <input name="food" placeholder="Mat inkl. moms (12 %)" inputMode="decimal" aria-label="Mat" /><input type="date" name="day" defaultValue={t} aria-label="Eventdag" /><button>Fakturera</button>
      </form>
      {o.packages.length > 0 && <p className="small muted">{o.packages.map((p) => `${p.day} ${p.customer}: aktivitet ${kr(p.activity)} kr, mat ${kr(p.food)} kr`).join(' · ')}</p>}
    </div>
  );
}
