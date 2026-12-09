import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { overview } from '@/lib/services/bike';
import { bikeAction, dayAction, depAction, rentAction, returnAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function Bike({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const o = await overview(company.id);
  const id = company.id, t = today();
  const free = o.bikes.filter((b) => !b.out);
  const pending = o.bikes.reduce((s, b) => s + b.pending, 0);
  const bank = <input name="bank_account" defaultValue="1930" inputMode="numeric" aria-label="Bankkonto" style={{ maxWidth: '5rem' }} />;
  return (
    <div style={{ maxWidth: 1300 }}>
      <h1>Cykelverkstad och uthyrning</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Reparation av cyklar har reducerad moms 6 %, försäljning av cyklar och tillbehör och uthyrning 25 %. Depositionen vid uthyrning är skuld tills cykeln
        lämnas tillbaka; det som behålls för skador är skadestånd utan moms. Hyrcyklarna skrivs av linjärt över 36 månader.</p>
      <h2>Dagskassa</h2>
      <form action={dayAction.bind(null, id)} className="row cy-day">
        <input name="repair" placeholder="Reparationer 6 %" inputMode="decimal" aria-label="Reparationer" /><input name="sales" placeholder="Försäljning 25 %" inputMode="decimal" aria-label="Försäljning" />
        <input type="date" name="day" defaultValue={t} aria-label="Datum" />{bank}<button>Bokför</button>
      </form>
      {o.days.length > 0 && <table className="small"><tbody>{o.days.map((d) => <tr key={d.id}><td>{d.day}</td><td className="num">{kr(d.repair)}</td><td className="num">{kr(d.sales)}</td></tr>)}</tbody></table>}
      <h2>Hyrcyklar</h2>
      <form action={bikeAction.bind(null, id)} className="row cy-bike">
        <input name="name" placeholder="Hyrcykel" maxLength={100} required aria-label="Hyrcykel" /><input name="gross" placeholder="Pris inkl. moms" inputMode="decimal" required aria-label="Pris" />
        <select name="rate" aria-label="Moms"><option value="25">25 %</option><option value="0">0 %</option></select><label className="small">Köpt <input type="date" name="acquired_on" defaultValue={t} aria-label="Köpt" /></label>{bank}<button>Bokför köp</button>
      </form>
      {pending > 0 && <form action={depAction.bind(null, id)} className="row cy-dep"><span className="small">{kr(pending)} kr att skriva av t.o.m. {o.last}</span><input type="hidden" name="month" value={o.last} /><button>Skriv av</button></form>}
      {o.bikes.length > 0 && <table className="small"><thead><tr><th>Cykel</th><th>Köpt</th><th className="num">Anskaffning</th><th className="num">Bokfört värde</th><th>Status</th></tr></thead>
        <tbody>{o.bikes.map((b) => <tr key={b.id} className="cy-bike-row" data-name={b.name}><td>{b.name}</td><td>{b.acquired_on}</td><td className="num">{kr(b.cost)}</td><td className="num cy-book">{kr(b.book)}</td><td>{b.out ? 'uthyrd' : 'ledig'}</td></tr>)}</tbody></table>}
      {free.length > 0 && <><h2>Uthyrning</h2>
        <form action={rentAction.bind(null, id)} className="row cy-rent">
          <select name="bike_id" aria-label="Hyrcykel">{free.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select><input name="customer" placeholder="Kund" maxLength={200} required aria-label="Kund" />
          <input name="days" placeholder="Dagar" inputMode="numeric" required aria-label="Dagar" style={{ maxWidth: '5rem' }} /><input name="gross" placeholder="Hyra inkl. moms" inputMode="decimal" required aria-label="Hyra" />
          <input name="deposit" placeholder="Deposition" inputMode="decimal" aria-label="Deposition" /><label className="small">Från <input type="date" name="from_day" defaultValue={t} aria-label="Från" /></label>{bank}<button>Hyr ut</button>
        </form></>}
      {o.rentals.length > 0 && <table className="small"><thead><tr><th>Cykel</th><th>Kund</th><th>Från</th><th>Åter senast</th><th className="num">Hyra</th><th className="num">Deposition</th><th>Återlämning</th></tr></thead>
        <tbody>{o.rentals.map((r) => <tr key={r.id} className="cy-rental-row" data-customer={r.customer}><td>{r.bike}</td><td>{r.customer}</td><td>{r.from_day}</td><td>{r.due}{r.late && <span className="warn"> försenad</span>}</td><td className="num">{kr(r.gross)}</td><td className="num">{kr(r.deposit)}</td>
          <td>{r.returned_on ? `${r.returned_on}${r.kept ? `, skadeavdrag ${kr(r.kept)} kr` : ''}` : <form action={returnAction.bind(null, id, r.id)} className="row cy-return"><input name="kept" placeholder="Skadeavdrag" inputMode="decimal" aria-label="Skadeavdrag" style={{ maxWidth: '7rem' }} /><input type="date" name="day" defaultValue={t} aria-label="Återlämnad" />{bank}<button className="small">Återlämnad</button></form>}</td></tr>)}</tbody></table>}
    </div>
  );
}
