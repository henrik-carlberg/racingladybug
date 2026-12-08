import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { overview } from '@/lib/services/car-rental';
import { carAction, paidAction, returnAction, startAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function Biluthyrning({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const o = await overview(company.id);
  const id = company.id, t = today();
  return (
    <div style={{ maxWidth: 1300 }}>
      <h1>Biluthyrning</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Hyran räknas per dygn plus kilometer över det fria antalet, med 25 % moms. Depositionen bokas som skuld och avräknas vid återlämning. Vid skada betalar kunden upp till självrisken
        (skadestånd utanför momsen) och resten blir en fordran på försäkringsbolaget. Beläggningen avser de senaste 90 dagarna.</p>
      <h2>Bilar</h2>
      <form action={carAction.bind(null, id)} className="row rn-car">
        <input name="regno" placeholder="Reg.nr" maxLength={20} required aria-label="Registreringsnummer" style={{ maxWidth: '7rem' }} /><input name="model" placeholder="Modell" maxLength={100} required aria-label="Modell" />
        <input name="day_rate" placeholder="Dygnspris exkl. moms" inputMode="decimal" required aria-label="Dygnspris" /><input name="free_km" placeholder="Fria km/dygn" inputMode="numeric" aria-label="Fria km" style={{ maxWidth: '7rem' }} />
        <input name="km_rate" placeholder="Pris extra km" inputMode="decimal" aria-label="Pris per extra km" style={{ maxWidth: '7rem' }} /><button>Spara bil</button>
      </form>
      {o.cars.length > 0 && <table><thead><tr><th>Bil</th><th className="num">Dygnspris</th><th className="num">Beläggning</th><th className="num">Hyresintäkt 12 mån</th></tr></thead>
        <tbody>{o.cars.map((c) => <tr key={c.id} className="rn-car-row" data-regno={c.regno}><td>{c.regno} <span className="muted small">{c.model}</span></td><td className="num">{kr(c.day_rate)}</td>
          <td className="num rn-util">{String(c.util).replace('.', ',')} %</td><td className="num rn-rev">{kr(c.revenue)}</td></tr>)}</tbody></table>}
      <h2>Ny hyra</h2>
      <form action={startAction.bind(null, id)} className="row rn-start">
        <select name="car_id" aria-label="Bil">{o.cars.map((c) => <option key={c.id} value={c.id}>{c.regno}</option>)}</select><input name="customer" placeholder="Kund" maxLength={200} required aria-label="Kund" />
        <label className="small">Från <input type="date" name="starts_on" defaultValue={t} aria-label="Från" /></label><label className="small">Till <input type="date" name="ends_on" required aria-label="Till" /></label>
        <input name="deposit" placeholder="Deposition" inputMode="decimal" aria-label="Deposition" style={{ maxWidth: '7rem' }} /><input name="bank_account" defaultValue="1930" inputMode="numeric" aria-label="Bankkonto" style={{ maxWidth: '5rem' }} /><button>Hyr ut</button>
      </form>
      {o.rentals.length > 0 && <table><thead><tr><th>Bil</th><th>Kund</th><th>Period</th><th className="num">Deposition</th><th>Status</th><th></th></tr></thead>
        <tbody>{o.rentals.map((r) => <tr key={r.id} className="rn-row" data-customer={r.customer}>
          <td>{r.regno}</td><td>{r.customer}</td><td>{r.starts_on} – {r.returned_on ?? r.ends_on}{r.overdue && <span className="bad rn-overdue"> Ej återlämnad</span>}</td><td className="num">{kr(r.deposit)}</td>
          <td>{r.returned_on ? <span className="small">{r.km} km, {kr(r.rental_net)} kr{r.insurer_due > 0 && <> · {r.insurer}: <span className="rn-due">{kr(r.insurer_due)}</span>{r.insurer_paid_on && <span className="good"> betald</span>}</>}</span> : 'Uthyrd'}</td>
          <td>{!r.returned_on && <form action={returnAction.bind(null, id, r.id)} className="row rn-return"><input type="date" name="returned_on" defaultValue={t} aria-label="Återlämnad" />
              <input name="km" placeholder="Körda km" inputMode="numeric" required aria-label="Körda km" style={{ maxWidth: '6rem' }} /><input name="fuel" placeholder="Tankning exkl. moms" inputMode="decimal" aria-label="Tankning" style={{ maxWidth: '8rem' }} />
              <input name="damage" placeholder="Skada" inputMode="decimal" aria-label="Skada" style={{ maxWidth: '6rem' }} /><input name="excess" placeholder="Självrisk" inputMode="decimal" aria-label="Självrisk" style={{ maxWidth: '6rem' }} />
              <input name="insurer" placeholder="Försäkringsbolag" maxLength={200} aria-label="Försäkringsbolag" style={{ maxWidth: '9rem' }} /><input name="bank_account" defaultValue="1930" inputMode="numeric" aria-label="Bankkonto" style={{ maxWidth: '5rem' }} /><button className="secondary">Återlämnad</button></form>}
            {r.open && <form action={paidAction.bind(null, id, r.id)} className="row rn-paid"><input name="bank_account" defaultValue="1930" inputMode="numeric" aria-label="Bankkonto" style={{ maxWidth: '5rem' }} /><input type="hidden" name="date" value={t} /><button className="secondary">Försäkringen betald</button></form>}</td>
        </tr>)}</tbody></table>}
    </div>
  );
}
