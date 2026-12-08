import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { overview } from '@/lib/services/winery';
import { BANDS, CHANNELS, prevMonthOf } from '@/lib/winery';
import { batchAction, bottleAction, costAction, declareAction, harvestAction, sellAction } from './actions';
const n1 = (n: number) => String(n).replace('.', ',');

export const dynamic = 'force-dynamic';

export default async function Vingard({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const o = await overview(company.id);
  const id = company.id, t = today();
  const stock = o.batches.filter((b) => b.bottled_on && (b.left ?? 0) > 0);
  return (
    <div style={{ maxWidth: 1300 }}>
      <h1>Vingård och cider</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Skörden registreras per druvsort. Kostnader för en tillverkning samlas på pågående arbete och flyttas till lager vid buteljering. Försäljning på gården, till krogar och till Systembolaget
        har 25 % moms och kostnaden för sålda liter tas från lagret. Alkoholskatten deklareras per månad efter skatteklass – satserna är förifyllda och ska stämmas av mot Skatteverkets aktuella satser.</p>
      {o.untaxed.length > 0 && <p className="bad wn-untaxed">Alkoholskatt ej deklarerad för {o.untaxed.join(', ')}</p>}
      <h2>Skörd</h2>
      <form action={harvestAction.bind(null, id)} className="row wn-harvest">
        <input name="variety" placeholder="Druvsort eller frukt" maxLength={100} required aria-label="Druvsort" /><input name="kg" placeholder="Kilo" inputMode="decimal" required aria-label="Kilo" style={{ maxWidth: '6rem' }} />
        <input type="date" name="day" defaultValue={t} aria-label="Skördedag" /><button>Registrera</button>
      </form>
      {o.harvests.length > 0 && <p className="small">{o.harvests.map((h) => `${h.year} ${h.variety}: ${n1(h.kg)} kg`).join(' · ')}</p>}
      <h2>Tillverkning</h2>
      <form action={batchAction.bind(null, id)} className="row wn-batch">
        <input name="name" placeholder="Namn (t.ex. Solaris 2026)" maxLength={100} required aria-label="Namn" /><input name="variety" placeholder="Druvsort" maxLength={100} aria-label="Druvsort" />
        <input name="abv" placeholder="Alkoholhalt %" inputMode="decimal" required aria-label="Alkoholhalt" style={{ maxWidth: '7rem' }} /><input type="date" name="started_on" defaultValue={t} aria-label="Startad" /><button>Starta</button>
      </form>
      {o.batches.length > 0 && <table><thead><tr><th>Tillverkning</th><th className="num">Alkohol</th><th className="num">Kostnad</th><th className="num">Liter</th><th className="num">Kvar</th><th className="num">Utbyte</th><th></th></tr></thead>
        <tbody>{o.batches.map((b) => <tr key={b.id} className="wn-row" data-name={b.name}><td>{b.name} <span className="muted small">{b.variety}</span></td><td className="num">{n1(b.abv / 10)} %</td><td className="num">{kr(b.cost)}</td>
          <td className="num">{b.liters != null ? n1(b.liters) : '–'}</td><td className="num wn-left">{b.left != null ? n1(b.left) : '–'}</td><td className="num">{b.yield != null ? `${n1(b.yield)} l/kg` : '–'}</td>
          <td>{!b.bottled_on && <><form action={costAction.bind(null, id, b.id)} className="row wn-cost"><input name="what" placeholder="Vad" maxLength={200} required aria-label="Vad" style={{ maxWidth: '8rem' }} />
            <input name="gross" placeholder="Inkl. moms" inputMode="decimal" required aria-label="Belopp" style={{ maxWidth: '7rem' }} /><select name="rate" aria-label="Momssats" defaultValue="25"><option value="25">25 %</option><option value="12">12 %</option><option value="6">6 %</option><option value="0">0 %</option></select>
            <input type="hidden" name="day" value={t} /><input type="hidden" name="bank_account" value="1930" /><button className="secondary">Kostnad</button></form>
            <form action={bottleAction.bind(null, id, b.id)} className="row wn-bottle"><input name="liters" placeholder="Liter" inputMode="decimal" required aria-label="Buteljerade liter" style={{ maxWidth: '6rem' }} /><input type="hidden" name="day" value={t} /><button className="secondary">Buteljera</button></form></>}</td></tr>)}</tbody></table>}
      <h2>Sälj</h2>
      <form action={sellAction.bind(null, id)} className="row wn-sell">
        <select name="batch_id" aria-label="Tillverkning">{stock.map((b) => <option key={b.id} value={b.id}>{b.name} ({n1(b.left ?? 0)} l)</option>)}</select>
        <select name="channel" aria-label="Kanal">{Object.entries(CHANNELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        <input name="buyer" placeholder="Köpare" maxLength={200} required aria-label="Köpare" /><input name="liters" placeholder="Liter" inputMode="decimal" required aria-label="Liter" style={{ maxWidth: '6rem' }} />
        <input name="net" placeholder="Belopp exkl. moms" inputMode="decimal" required aria-label="Belopp" /><input type="date" name="day" defaultValue={t} aria-label="Datum" />
        <input name="bank_account" defaultValue="1930" inputMode="numeric" aria-label="Bankkonto" style={{ maxWidth: '5rem' }} /><button>Sälj</button>
      </form>
      {o.sales.length > 0 && <table><thead><tr><th>Datum</th><th>Vin</th><th>Köpare</th><th className="num">Liter</th><th className="num">Belopp</th></tr></thead>
        <tbody>{o.sales.map((s) => <tr key={s.id} className="wn-sale"><td>{s.day}</td><td>{s.batch}</td><td>{s.buyer} <span className="muted small">{CHANNELS[s.channel]}</span></td><td className="num">{n1(s.liters)}</td><td className="num">{kr(s.net)}</td></tr>)}</tbody></table>}
      <h2>Alkoholskatt</h2>
      <form action={declareAction.bind(null, id)} className="row wn-declare">
        <input name="month" defaultValue={o.untaxed[0] ?? prevMonthOf(t)} placeholder="ÅÅÅÅ-MM" maxLength={7} required aria-label="Månad" style={{ maxWidth: '6rem' }} />
        {BANDS.map((b) => <label key={b.key} className="small">{b.label} <input name={`rate_${b.key}`} defaultValue={n1(b.rate)} inputMode="decimal" aria-label={`Sats ${b.label}`} style={{ maxWidth: '5rem' }} /> kr/l</label>)}
        <button>Deklarera</button>
      </form>
      {o.taxes.length > 0 && <table><thead><tr><th>Månad</th><th className="num">Liter</th><th className="num">Skatt</th></tr></thead>
        <tbody>{o.taxes.map((x) => <tr key={x.month} className="wn-tax" data-month={x.month}><td>{x.month}</td><td className="num">{n1(x.liters)}</td><td className="num">{kr(x.tax)}</td></tr>)}</tbody></table>}
    </div>
  );
}
