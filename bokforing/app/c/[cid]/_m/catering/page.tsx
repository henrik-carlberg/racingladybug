import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { overview } from '@/lib/services/catering';
import { DEPOSIT_WARN_DAYS, FOOD_COST_WARN_PCT } from '@/lib/catering';
import { costAction, depositAction, eventAction, invoiceAction, lossAction } from './actions';

export const dynamic = 'force-dynamic';
const p = (v: number) => String(v).replace('.', ',');

export default async function Catering({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const o = await overview(company.id);
  const id = company.id, t = today();
  const bank = <input name="bank_account" defaultValue="1930" inputMode="numeric" aria-label="Bankkonto" style={{ maxWidth: '5rem' }} />;
  return (
    <div style={{ maxWidth: 1250 }}>
      <h1>Catering</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Mat som levereras och serveras är en cateringtjänst med 12 % moms, även serveringspersonalen. Alkoholdrycker och uthyrning av utrustning har 25 %. Handpenning
        momsas när den betalas och dras av på slutfakturan. Råvarukostnad över {FOOD_COST_WARN_PCT} % av matintäkten och obetald handpenning {DEPOSIT_WARN_DAYS} dagar före markeras.
        Ersättning för utrustning som inte kommit tillbaka är skadestånd utan moms.</p>
      <h2>Ny beställning</h2>
      <form action={eventAction.bind(null, id)} className="row ct-new">
        <input name="customer" placeholder="Kund" maxLength={200} required aria-label="Kund" />
        <input type="date" name="event_date" required aria-label="Datum för evenemanget" />
        <input name="guests" placeholder="Gäster" inputMode="numeric" required aria-label="Antal gäster" style={{ maxWidth: '6rem' }} />
        <input name="food" placeholder="Mat och servering exkl. moms (kr)" inputMode="decimal" aria-label="Mat och servering" />
        <input name="drinks" placeholder="Drycker exkl. moms (kr)" inputMode="decimal" aria-label="Drycker" />
        <input name="equipment" placeholder="Utrustning exkl. moms (kr)" inputMode="decimal" aria-label="Utrustning" />
        <input name="deposit_pct" defaultValue="30" inputMode="numeric" aria-label="Handpenning (%)" style={{ maxWidth: '5rem' }} />
        <button>Registrera beställning</button>
      </form>
      {o.events.map((e) => <div key={e.id} className="card ct-event" data-customer={e.customer} style={{ marginBottom: '1rem' }}>
        <h3>{e.event_date}: {e.customer} <span className="muted small">{e.guests} gäster · totalt {kr(e.total)} kr inkl. moms</span></h3>
        <p className="small">Mat {kr(e.food)} · drycker {kr(e.drinks)} · utrustning {kr(e.equipment)} · råvaror {kr(e.food_cost)} kr (<span className="ct-pct">{p(e.pct)}</span> %)
          {e.highCost && <span className="bad"> Hög råvarukostnad</span>}{e.depositLate && <span className="bad"> Handpenningen är inte betald</span>}</p>
        {e.deposit_pct > 0 && (e.deposit_paid_on ? <p className="good small">Handpenning {kr(e.deposit_gross)} kr betald {e.deposit_paid_on}</p>
          : !e.invoiced_on && <form action={depositAction.bind(null, id, e.id)} className="row ct-deposit"><input type="hidden" name="date" value={t} />{bank}<button className="secondary">Handpenning {kr(e.deposit)} kr betald</button></form>)}
        <form action={costAction.bind(null, id, e.id)} className="row ct-cost">
          <input name="description" placeholder="Råvaror" maxLength={200} required aria-label="Beskrivning" />
          <input name="gross" placeholder="Belopp inkl. moms (kr)" inputMode="decimal" required aria-label="Belopp" />
          <select name="vat_rate" defaultValue="12" aria-label="Momssats"><option value="12">12 %</option><option value="25">25 %</option><option value="0">0 %</option></select>
          <input type="date" name="day" defaultValue={t} aria-label="Datum" />{bank}<button className="secondary">Bokför råvaror</button>
        </form>
        {e.invoiced_on ? <p className="good small">Slutfakturerad {e.invoiced_on}</p>
          : e.event_date <= t && <form action={invoiceAction.bind(null, id, e.id)} className="row ct-invoice"><input type="hidden" name="date" value={t} /><button>Slutfakturera</button></form>}
        {e.event_date <= t && <form action={lossAction.bind(null, id, e.id)} className="row ct-loss">
          <input name="description" placeholder="Saknad utrustning" maxLength={200} required aria-label="Saknad utrustning" />
          <input name="amount" placeholder="Ersättning (kr)" inputMode="decimal" required aria-label="Ersättning" />
          <input type="date" name="day" defaultValue={t} aria-label="Datum" /><button className="secondary">Debitera förlust</button>
        </form>}
        {e.losses.length > 0 && <p className="small">Förlorad utrustning: {e.losses.map((x) => `${x.description} ${kr(x.amount)} kr`).join(', ')}</p>}
      </div>)}
      {!o.events.length && <p className="muted">Inga beställningar.</p>}
    </div>
  );
}
