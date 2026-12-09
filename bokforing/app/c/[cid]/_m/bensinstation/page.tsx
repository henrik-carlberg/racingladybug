import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { overview } from '@/lib/services/fuel';
import { cardAction, dayAction, pumpAction, readAction, settleAction, washAction } from './actions';

export const dynamic = 'force-dynamic';
const lit = (n: number) => String(n).replace('.', ',');

export default async function FuelStation({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const o = await overview(company.id);
  const id = company.id, t = today();
  const closed = o.open.filter((m) => m.closed);
  const bank = <input name="bank_account" defaultValue="1930" inputMode="numeric" aria-label="Bankkonto" style={{ maxWidth: '5rem' }} />;
  return (
    <div style={{ maxWidth: 1300 }}>
      <h1>Bensinstation och biltvätt</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Drivmedel säljs i kommission för oljebolaget: kassan är oljebolagets och stationens intäkt är provisionen, som avräknas per månad med 25 % moms.
        Butiken säljer livsmedel med 12 % och övriga varor med 25 % moms, biltvätten 25 %. Tvättkort är förskott som intäktsförs per tvätt. Pumpmätarna jämförs med kassans liter.</p>
      <h2>Dagskassa</h2>
      <form action={dayAction.bind(null, id)} className="row fs-day">
        <input name="fuel" placeholder="Drivmedel inkl. moms" inputMode="decimal" aria-label="Drivmedel" /><input name="liters" placeholder="Liter" inputMode="decimal" aria-label="Liter" style={{ maxWidth: '6rem' }} />
        <input name="food" placeholder="Butik livsmedel" inputMode="decimal" aria-label="Butik livsmedel" /><input name="goods" placeholder="Butik övrigt" inputMode="decimal" aria-label="Butik övrigt" />
        <input name="wash" placeholder="Biltvätt" inputMode="decimal" aria-label="Biltvätt" /><input type="date" name="day" defaultValue={t} aria-label="Datum" />{bank}<button>Bokför</button>
      </form>
      {o.days.length > 0 && <table className="small"><thead><tr><th>Datum</th><th className="num">Drivmedel</th><th className="num">Liter</th><th className="num">Livsmedel</th><th className="num">Övrigt</th><th className="num">Tvätt</th></tr></thead>
        <tbody>{o.days.map((d) => <tr key={d.id} className="fs-day-row"><td>{d.day}</td><td className="num">{kr(d.fuel)}</td><td className="num">{lit(d.liters)}</td><td className="num">{kr(d.food)}</td><td className="num">{kr(d.goods)}</td><td className="num">{kr(d.wash)}</td></tr>)}</tbody></table>}
      <h2>Avräkning med oljebolaget</h2>
      {o.open.length > 0 && <table className="small"><thead><tr><th>Månad</th><th className="num">Drivmedelskassa</th></tr></thead>
        <tbody>{o.open.map((m) => <tr key={m.month} className="fs-open-row" data-month={m.month}><td>{m.month}{!m.closed && <span className="muted"> pågår</span>}</td><td className="num">{kr(m.fuel)}</td></tr>)}</tbody></table>}
      {closed.length > 0 ? <form action={settleAction.bind(null, id)} className="row fs-settle">
        <select name="period" aria-label="Månad">{closed.map((m) => <option key={m.month}>{m.month}</option>)}</select>
        <input name="commission" placeholder="Provision exkl. moms" inputMode="decimal" required aria-label="Provision" /><input type="date" name="day" defaultValue={t} aria-label="Betald" />{bank}<button>Bokför avräkning</button>
      </form> : <p className="small muted">Ingen avslutad månad att avräkna.</p>}
      {o.settlements.length > 0 && <p className="small muted">{o.settlements.map((s) => `${s.period}: ${kr(s.fuel)} kr, provision ${kr(s.commission)} kr`).join(' · ')}</p>}
      <h2>Tvättkort</h2>
      <form action={cardAction.bind(null, id)} className="row fs-card">
        <input name="customer" placeholder="Kund" maxLength={200} required aria-label="Kund" /><input name="washes" placeholder="Tvättar" inputMode="numeric" required aria-label="Antal tvättar" style={{ maxWidth: '5rem' }} />
        <input name="gross" placeholder="Pris inkl. moms" inputMode="decimal" required aria-label="Pris" /><label className="small">Såld <input type="date" name="sold_on" defaultValue={t} aria-label="Såld" /></label>{bank}<button>Bokför</button>
      </form>
      {o.cards.length > 0 && <table><thead><tr><th>Kund</th><th>Såld</th><th className="num">Tvättar</th><th className="num">Netto</th><th className="num">Intäktsfört</th><th></th></tr></thead>
        <tbody>{o.cards.map((c) => <tr key={c.id} className="fs-card-row" data-customer={c.customer}><td>{c.customer}</td><td>{c.sold_on}</td><td className="num fs-used">{c.used} / {c.washes}</td><td className="num">{kr(c.net)}</td>
          <td className="num fs-recognized">{kr(c.recognized)}</td><td>{c.used < c.washes && <form action={washAction.bind(null, id, c.id)} className="row fs-wash"><input type="date" name="date" defaultValue={t} aria-label="Datum" /><button className="small">Tvätt</button></form>}</td></tr>)}</tbody></table>}
      <h2>Pumpmätare</h2>
      <form action={pumpAction.bind(null, id)} className="row fs-pump">
        <input name="name" placeholder="Pump" maxLength={100} required aria-label="Pump" /><input name="reading" placeholder="Mätarställning" inputMode="decimal" required aria-label="Mätarställning" />
        <input type="date" name="day" defaultValue={t} aria-label="Avläst" /><button>Lägg till</button>
      </form>
      {o.pumps.length > 0 && <table className="small"><thead><tr><th>Pump</th><th className="num">Senaste ställning</th><th>Avläst</th><th>Ny avläsning</th></tr></thead>
        <tbody>{o.pumps.map((p) => <tr key={p.id} className="fs-pump-row" data-name={p.name}><td>{p.name}</td><td className="num">{lit(p.reading)}</td><td>{p.read_on}</td>
          <td><form action={readAction.bind(null, id, p.id)} className="row fs-read"><input name="reading" placeholder="Ställning" inputMode="decimal" required aria-label="Mätarställning" /><input type="date" name="day" defaultValue={t} aria-label="Avläst" /><button className="small">Spara</button></form></td></tr>)}</tbody></table>}
      {o.meter.length > 0 && <table className="small"><thead><tr><th>Månad</th><th className="num">Pumpmätare liter</th><th className="num">Kassans liter</th><th className="num">Skillnad</th></tr></thead>
        <tbody>{o.meter.map((m) => <tr key={m.month} className="fs-meter-row" data-month={m.month}><td>{m.month}</td><td className="num">{lit(m.metered)}</td><td className="num">{lit(m.reported)}</td><td className="num fs-gap">{lit(m.gap)}</td></tr>)}</tbody></table>}
    </div>
  );
}
