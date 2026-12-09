import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { overview } from '@/lib/services/music';
import { buyAction, costAction, gigAction, paidAction, royaltyAction, sellAction, tourAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function Artist({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const o = await overview(company.id);
  const id = company.id, t = today();
  const bank = <input name="bank_account" defaultValue="1930" inputMode="numeric" aria-label="Bankkonto" style={{ maxWidth: '5rem' }} />;
  const rate = <select name="rate" defaultValue="25" aria-label="Momssats"><option value="25">25 %</option><option value="12">12 %</option><option value="6">6 %</option><option value="0">0 %</option></select>;
  return (
    <div style={{ maxWidth: 1300 }}>
      <h1>Musiker och artist</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Gage för framträdanden faktureras med 6 % moms; agentens eller bokningsbolagets provision är en kostnad med 25 % moms. Upphovsrättsersättningar bokförs med 6 % moms
        eller utan moms beroende på ersättningens art – kontrollera mot avräkningen. Merchandise säljs med 25 % moms och varukostnaden räknas med genomsnittspris.</p>
      <h2>Turnéer</h2>
      <form action={tourAction.bind(null, id)} className="row mu-tour">
        <input name="name" placeholder="Turné" maxLength={100} required aria-label="Turné" /><input name="budget" placeholder="Kostnadsbudget" inputMode="decimal" aria-label="Kostnadsbudget" /><button>Lägg till</button>
      </form>
      {o.tours.length > 0 && <table><thead><tr><th>Turné</th><th className="num">Spelningar</th><th className="num">Gage</th><th className="num">Provision</th><th className="num">Kostnader</th><th className="num">Budget kvar</th><th className="num">Resultat</th><th>Kostnad</th></tr></thead>
        <tbody>{o.tours.map((x) => <tr key={x.id} className="mu-tour-row" data-name={x.name}><td>{x.name}</td><td className="num">{x.gigs}</td><td className="num">{kr(x.fees)}</td><td className="num">{kr(x.commission)}</td>
          <td className="num">{kr(x.costs)}</td><td className="num mu-left">{x.budget ? kr(x.left) : ''}</td><td className="num mu-result">{kr(x.result)}</td>
          <td><form action={costAction.bind(null, id, x.id)} className="row mu-cost"><input name="what" placeholder="Vad" maxLength={200} required aria-label="Vad" /><input name="gross" placeholder="Inkl. moms" inputMode="decimal" required aria-label="Belopp" style={{ maxWidth: '7rem' }} />
            {rate}<input type="date" name="day" defaultValue={t} aria-label="Datum" />{bank}<button className="small">Bokför</button></form></td></tr>)}</tbody></table>}
      <h2>Spelning</h2>
      <form action={gigAction.bind(null, id)} className="row mu-gig">
        <input name="venue" placeholder="Arrangör eller scen" maxLength={200} required aria-label="Arrangör" /><input name="fee" placeholder="Gage exkl. moms" inputMode="decimal" required aria-label="Gage" />
        <input name="agent_pct" placeholder="Agent %" inputMode="decimal" aria-label="Agentens provision" style={{ maxWidth: '6rem' }} />
        <select name="tour_id" aria-label="Turné" defaultValue=""><option value="">Ingen turné</option>{o.tours.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
        <input type="date" name="day" defaultValue={t} aria-label="Spelning" /><button>Fakturera</button>
      </form>
      {o.gigs.length > 0 && <table><thead><tr><th>Datum</th><th>Arrangör</th><th>Turné</th><th className="num">Gage</th><th className="num">Provision</th><th className="num">Att få</th><th></th></tr></thead>
        <tbody>{o.gigs.map((g) => <tr key={g.id} className="mu-gig-row" data-venue={g.venue} data-overdue={g.overdue ? '1' : '0'}><td>{g.day}</td><td>{g.venue}</td><td>{g.tour ?? ''}</td><td className="num">{kr(g.fee)}</td>
          <td className="num">{kr(g.commission)}</td><td className="num">{kr(g.gross)}</td>
          <td>{g.paid_on ? `Betald ${g.paid_on}` : <form action={paidAction.bind(null, id, g.id)} className="row mu-paid"><input type="date" name="date" defaultValue={t} aria-label="Betald" />{bank}<button className="small">Betald</button></form>}</td></tr>)}</tbody></table>}
      <h2>Upphovsrättsersättningar</h2>
      <form action={royaltyAction.bind(null, id)} className="row mu-royalty">
        <input name="society" placeholder="Organisation (STIM, SAMI …)" maxLength={100} required aria-label="Organisation" /><input name="period" placeholder="Period" maxLength={20} required aria-label="Period" style={{ maxWidth: '8rem' }} />
        <input name="net" placeholder="Belopp exkl. moms" inputMode="decimal" required aria-label="Belopp" /><select name="rate" defaultValue="6" aria-label="Moms"><option value="6">6 % moms</option><option value="0">Ingen moms</option></select>
        <input type="date" name="day" defaultValue={t} aria-label="Utbetald" />{bank}<button>Bokför</button>
      </form>
      {o.royalties.length > 0 && <p className="small muted">{o.royalties.map((r) => `${r.society} ${r.period}: ${kr(r.net)} kr${r.rate ? ' + 6 % moms' : ''}`).join(' · ')}</p>}
      <h2>Merchandise</h2>
      <p className="small">I lager: <strong className="mu-stock">{o.merch.units} st</strong> värderade till <span className="mu-value">{kr(o.merch.value)}</span> kr</p>
      <form action={buyAction.bind(null, id)} className="row mu-buy">
        <input name="units" placeholder="Antal" inputMode="numeric" required aria-label="Antal" style={{ maxWidth: '6rem' }} /><input name="gross" placeholder="Belopp inkl. moms" inputMode="decimal" required aria-label="Belopp" />
        <input type="date" name="day" defaultValue={t} aria-label="Datum" />{bank}<button>Bokför inköp</button>
      </form>
      <form action={sellAction.bind(null, id)} className="row mu-sell">
        <input name="units" placeholder="Antal" inputMode="numeric" required aria-label="Antal" style={{ maxWidth: '6rem' }} /><input name="gross" placeholder="Försäljning inkl. moms" inputMode="decimal" required aria-label="Försäljning" />
        <input type="date" name="day" defaultValue={t} aria-label="Datum" />{bank}<button>Bokför försäljning</button>
      </form>
    </div>
  );
}
