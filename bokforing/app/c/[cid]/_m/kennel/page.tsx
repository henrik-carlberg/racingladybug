import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { overview } from '@/lib/services/kennel';
import { costAction, depAction, depositAction, dogAction, litterAction, refundAction, retireAction, sellAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function Kennel({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const o = await overview(company.id);
  const id = company.id, t = today();
  const pending = o.dogs.reduce((s, d) => s + d.pending, 0);
  const bank = <input name="bank_account" defaultValue="1930" inputMode="numeric" aria-label="Bankkonto" style={{ maxWidth: '5rem' }} />;
  return (
    <div style={{ maxWidth: 1300 }}>
      <h1>Kennel och hunduppfödning</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Kostnader per kull (täckavgift, veterinär, foder) samlas som lager och blir varukostnad när valparna säljs, jämnt per valp. Valpar säljs med 25 % moms; handpenning vid reservation
        är förskott med moms och räknas av vid försäljningen eller återbetalas. Avelsdjur skrivs av linjärt på fem år.</p>
      <h2>Avelsdjur</h2>
      <form action={dogAction.bind(null, id)} className="row kn-dog">
        <input name="name" placeholder="Namn" maxLength={100} required aria-label="Namn" /><input name="gross" placeholder="Pris" inputMode="decimal" required aria-label="Pris" />
        <select name="rate" defaultValue="0" aria-label="Moms"><option value="0">Ingen moms (privat säljare)</option><option value="25">25 %</option></select>
        <label className="small">Köpt <input type="date" name="acquired_on" defaultValue={t} aria-label="Köpt" /></label>{bank}<button>Bokför köp</button>
      </form>
      {o.dogs.length > 0 && <table><thead><tr><th>Avelsdjur</th><th>Köpt</th><th className="num">Anskaffning</th><th className="num">Bokfört värde</th><th className="num">Att skriva av</th><th></th></tr></thead>
        <tbody>{o.dogs.map((d) => <tr key={d.id} className="kn-dog-row" data-name={d.name}><td>{d.name}</td><td>{d.acquired_on}</td><td className="num">{kr(d.cost)}</td><td className="num kn-book">{kr(d.book)}</td>
          <td className="num">{d.pending ? kr(d.pending) : ''}</td><td>{d.retired_on ? `Avyttrad ${d.retired_on}` : <form action={retireAction.bind(null, id, d.id)} className="row kn-retire">
            <input name="price" placeholder="Pris inkl. moms" inputMode="decimal" aria-label="Pris" style={{ maxWidth: '7rem' }} /><input type="date" name="date" defaultValue={t} aria-label="Datum" />{bank}<button className="small">Sälj eller utrangera</button></form>}</td></tr>)}</tbody></table>}
      {pending > 0 && <form action={depAction.bind(null, id)} className="row kn-dep"><input name="month" defaultValue={o.last} maxLength={7} aria-label="Månad" style={{ maxWidth: '6rem' }} /><button>Skriv av t.o.m. månaden ({kr(pending)} kr)</button></form>}
      <h2>Kullar</h2>
      <form action={litterAction.bind(null, id)} className="row kn-litter">
        <input name="name" placeholder="Kull, t.ex. A-kullen" maxLength={100} required aria-label="Kull" /><input name="mother" placeholder="Tik" maxLength={100} aria-label="Tik" />
        <label className="small">Född <input type="date" name="born_on" defaultValue={t} aria-label="Född" /></label><input name="puppies" placeholder="Valpar" inputMode="numeric" required aria-label="Valpar" style={{ maxWidth: '5rem' }} /><button>Registrera</button>
      </form>
      {o.litters.length > 0 && <table><thead><tr><th>Kull</th><th>Född</th><th className="num">Valpar</th><th className="num">Sålda</th><th className="num">Lediga</th><th className="num">Kostnad</th><th className="num">Per valp</th><th className="num">Intäkt</th><th className="num">Resultat</th></tr></thead>
        <tbody>{o.litters.map((l) => <tr key={l.id} className="kn-litter-row" data-name={l.name}><td>{l.name} <span className="muted small">{l.mother}</span></td><td>{l.born_on}</td><td className="num">{l.puppies}</td><td className="num kn-sold">{l.sold}</td>
          <td className="num kn-left">{l.left}</td><td className="num">{kr(l.cost)}</td><td className="num">{kr(l.perPuppy)}</td><td className="num">{kr(l.revenue)}</td><td className="num kn-result">{kr(l.result)}</td></tr>)}</tbody></table>}
      {o.litters.filter((l) => l.sold < l.puppies).map((l) => <div key={l.id} className="kn-open" data-name={l.name}>
        <h3>{l.name}</h3>
        <form action={costAction.bind(null, id, l.id)} className="row kn-cost">
          <input name="what" placeholder="Vad (täckavgift, veterinär, foder)" maxLength={200} required aria-label="Vad" /><input name="gross" placeholder="Belopp inkl. moms" inputMode="decimal" required aria-label="Belopp" />
          <select name="rate" defaultValue="25" aria-label="Momssats"><option value="25">25 %</option><option value="12">12 %</option><option value="0">0 %</option></select>
          <input type="date" name="day" defaultValue={t} aria-label="Datum" />{bank}<button>Bokför kostnad</button>
        </form>
        <form action={depositAction.bind(null, id, l.id)} className="row kn-deposit">
          <input name="buyer" placeholder="Köpare" maxLength={200} required aria-label="Köpare" /><input name="gross" placeholder="Handpenning" inputMode="decimal" required aria-label="Handpenning" />
          <input type="date" name="day" defaultValue={t} aria-label="Betald" />{bank}<button>Bokför handpenning</button>
        </form>
        <form action={sellAction.bind(null, id, l.id)} className="row kn-sell">
          <select name="deposit_id" aria-label="Handpenning" defaultValue=""><option value="">Utan handpenning</option>{o.deposits.filter((d) => d.litter_id === l.id).map((d) => <option key={d.id} value={d.id}>{d.buyer} ({kr(d.gross)} kr)</option>)}</select>
          <input name="buyer" placeholder="Köpare (utan handpenning)" maxLength={200} aria-label="Köpare" /><input name="price" placeholder="Pris inkl. moms" inputMode="decimal" required aria-label="Pris" />
          <input type="date" name="day" defaultValue={t} aria-label="Såld" />{bank}<button>Sälj valp</button>
        </form>
      </div>)}
      {o.deposits.length > 0 && <>
        <h2>Handpenningar</h2>
        <table className="small"><thead><tr><th>Betald</th><th>Kull</th><th>Köpare</th><th className="num">Belopp</th><th></th></tr></thead>
          <tbody>{o.deposits.map((d) => <tr key={d.id} className="kn-deposit-row" data-buyer={d.buyer}><td>{d.day}</td><td>{d.litter}</td><td>{d.buyer}</td><td className="num">{kr(d.gross)}</td>
            <td><form action={refundAction.bind(null, id, d.id)} className="row kn-refund"><input type="date" name="date" defaultValue={t} aria-label="Återbetald" />{bank}<button className="small">Återbetala</button></form></td></tr>)}</tbody></table>
      </>}
    </div>
  );
}
