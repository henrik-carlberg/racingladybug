import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { overview } from '@/lib/services/ski';
import { dayAction, passAction, recognizeAction, snowAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function Skidanlaggning({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const o = await overview(company.id);
  const id = company.id, t = today();
  const bank = <input name="bank_account" defaultValue="1930" inputMode="numeric" aria-label="Bankkonto" style={{ maxWidth: '5rem' }} />;
  return (
    <div style={{ maxWidth: 1250 }}>
      <h1>Skidanläggning</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Liftkort är personbefordran med 6 % moms, uthyrning och skidskola har 25 %. Säsongskort säljs i förskott och intäktsförs jämnt december–april.
        Snötillverkningen följs per dag och som kostnad per liftdag.</p>
      <h2>Dagskassa</h2>
      <form action={dayAction.bind(null, id)} className="row sk-day">
        <input type="date" name="day" defaultValue={t} aria-label="Datum" /><input name="lift" placeholder="Liftkort inkl. moms" inputMode="decimal" aria-label="Liftkort" />
        <input name="rental" placeholder="Uthyrning inkl. moms" inputMode="decimal" aria-label="Uthyrning" /><input name="school" placeholder="Skidskola inkl. moms" inputMode="decimal" aria-label="Skidskola" />{bank}<button>Bokför dagen</button>
      </form>
      <table className="small"><thead><tr><th>Dag</th><th className="num">Liftkort</th><th className="num">Uthyrning</th><th className="num">Skidskola</th></tr></thead>
        <tbody>{o.days.map((d) => <tr key={d.id}><td>{d.day}</td><td className="num">{kr(d.lift)}</td><td className="num">{kr(d.rental)}</td><td className="num">{kr(d.school)}</td></tr>)}</tbody></table>
      <h2>Säsongskort</h2>
      <form action={passAction.bind(null, id)} className="row sk-pass">
        <input name="holder" placeholder="Kortinnehavare" maxLength={200} required aria-label="Kortinnehavare" /><input name="season" defaultValue={String(o.cur)} inputMode="numeric" aria-label="Säsong (startår)" style={{ maxWidth: '5rem' }} />
        <input name="gross" placeholder="Pris inkl. moms" inputMode="decimal" required aria-label="Pris" /><input type="date" name="sold_on" defaultValue={t} aria-label="Såld" />{bank}<button className="secondary">Sälj kort</button>
      </form>
      <table className="small"><thead><tr><th>Säsong</th><th className="num">Kort</th><th className="num">Förskott</th><th className="num">Intäktsfört</th><th className="num">Kvar</th><th>Nästa</th><th></th></tr></thead>
        <tbody>{o.seasons.map((s) => <tr key={s.season} className="sk-season" data-season={s.season}><td>{s.season}/{s.season + 1}</td><td className="num">{s.passes}</td><td className="num">{kr(s.net)}</td><td className="num">{kr(s.done)}</td>
          <td className="num sk-left">{kr(s.remaining)}</td><td>{s.next ?? 'Klar'}{s.next && ` (${kr(s.amount)} kr)`}</td>
          <td>{s.due && <form action={recognizeAction.bind(null, id)}><input type="hidden" name="season" value={s.season} /><button className="secondary">Intäktsför {s.next}</button></form>}</td></tr>)}</tbody></table>
      <h2>Snötillverkning</h2>
      <form action={snowAction.bind(null, id)} className="row sk-snow">
        <input type="date" name="day" defaultValue={t} aria-label="Datum" /><input name="gross" placeholder="Kostnad inkl. moms (el, diesel)" inputMode="decimal" required aria-label="Kostnad" />
        <input name="hours" placeholder="Timmar" inputMode="decimal" aria-label="Timmar" style={{ maxWidth: '6rem' }} />{bank}<button className="secondary">Bokför</button>
      </form>
      <p className="small">Säsongen {o.cur}/{o.cur + 1}: snötillverkning {kr(o.snowCost)} kr över {o.liftDays} liftdagar = <strong className="sk-perday">{kr(o.perLiftDay)}</strong> kr per liftdag</p>
    </div>
  );
}
