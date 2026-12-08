import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { overview } from '@/lib/services/distillery';
import { CHANNELS, SPIRIT_RATE } from '@/lib/distillery';
import { bottleAction, costAction, declareAction, gaugeAction, sellAction, startAction } from './actions';

export const dynamic = 'force-dynamic';
const lit = (n: number) => String(n).replace('.', ',');

export default async function Distillery({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const o = await overview(company.id);
  const id = company.id, t = today();
  const open = o.batches.filter((b) => !b.bottled_on), bottled = o.batches.filter((b) => b.bottled_on && (b.left ?? 0) > 0);
  const bank = <input name="bank_account" defaultValue="1930" inputMode="numeric" aria-label="Bankkonto" style={{ maxWidth: '5rem' }} />;
  return (
    <div style={{ maxWidth: 1300 }}>
      <h1>Destilleri</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Kostnader samlas per tillverkning som pågående arbete och flyttas till färdiga varor vid buteljering. Under fatlagring mäts volym och alkoholhalt för att följa avdunstningen.
        Alkoholskatt beräknas på liter ren alkohol för försäljning i Sverige och redovisas per månad; export utanför EU är skattefri och momsfri. Kontrollera skattesatsen mot Skatteverket.</p>
      <h2>Tillverkningar</h2>
      <form action={startAction.bind(null, id)} className="row dy-start">
        <input name="name" placeholder="Namn, t.ex. Fat 12" maxLength={100} required aria-label="Namn" /><input name="kind" placeholder="Sort" maxLength={100} aria-label="Sort" />
        <label className="small">Startad <input type="date" name="started_on" defaultValue={t} aria-label="Startad" /></label><button>Starta</button>
      </form>
      {o.batches.length > 0 && <table><thead><tr><th>Tillverkning</th><th>Startad</th><th className="num">Kostnad</th><th>Senaste mätning</th><th className="num">Avdunstat</th><th>Buteljerad</th><th className="num">Kvar liter</th></tr></thead>
        <tbody>{o.batches.map((b) => <tr key={b.id} className="dy-batch-row" data-name={b.name}><td>{b.name} <span className="muted small">{b.kind}</span></td><td>{b.started_on}</td><td className="num dy-cost">{kr(b.cost)}</td>
          <td>{b.lastGauge ? `${b.lastGauge.day}: ${lit(b.lastGauge.liters)} l à ${lit(b.lastGauge.abv / 10)} % = ${lit(b.lastGauge.lpa)} l ren alkohol` : ''}</td>
          <td className="num dy-loss">{b.loss ? `${lit(b.loss)} %` : ''}</td><td>{b.bottled_on ? `${b.bottled_on}: ${lit(b.liters ?? 0)} l à ${lit((b.abv ?? 0) / 10)} %` : ''}</td><td className="num dy-left">{b.left == null ? '' : lit(b.left)}</td></tr>)}</tbody></table>}
      {open.map((b) => <div key={b.id} className="dy-open" data-name={b.name}>
        <h3>{b.name}</h3>
        <form action={costAction.bind(null, id, b.id)} className="row dy-cost-form">
          <input name="what" placeholder="Vad (råvara, fat, energi)" maxLength={200} required aria-label="Vad" /><input name="gross" placeholder="Belopp inkl. moms" inputMode="decimal" required aria-label="Belopp" />
          <select name="rate" defaultValue="25" aria-label="Momssats"><option value="25">25 %</option><option value="12">12 %</option><option value="6">6 %</option><option value="0">0 %</option></select>
          <input type="date" name="day" defaultValue={t} aria-label="Datum" />{bank}<button>Bokför kostnad</button>
        </form>
        <form action={gaugeAction.bind(null, id, b.id)} className="row dy-gauge">
          <input name="liters" placeholder="Liter" inputMode="decimal" required aria-label="Liter" style={{ maxWidth: '6rem' }} /><input name="abv" placeholder="Alkohol %" inputMode="decimal" required aria-label="Alkoholhalt" style={{ maxWidth: '6rem' }} />
          <input type="date" name="day" defaultValue={t} aria-label="Mätdag" /><button>Spara mätning</button>
        </form>
        <form action={bottleAction.bind(null, id, b.id)} className="row dy-bottle">
          <input name="liters" placeholder="Buteljerade liter" inputMode="decimal" required aria-label="Buteljerade liter" style={{ maxWidth: '8rem' }} /><input name="abv" placeholder="Alkohol %" inputMode="decimal" required aria-label="Alkoholhalt" style={{ maxWidth: '6rem' }} />
          <input type="date" name="day" defaultValue={t} aria-label="Buteljerad" /><button>Buteljera</button>
        </form>
      </div>)}
      {bottled.length > 0 && <>
        <h2>Försäljning</h2>
        <form action={sellAction.bind(null, id)} className="row dy-sell">
          <select name="batch_id" aria-label="Tillverkning">{bottled.map((b) => <option key={b.id} value={b.id}>{b.name} ({lit(b.left ?? 0)} l kvar)</option>)}</select>
          <select name="channel" aria-label="Kanal">{Object.entries(CHANNELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
          <input name="buyer" placeholder="Köpare" maxLength={200} required aria-label="Köpare" /><input name="liters" placeholder="Liter" inputMode="decimal" required aria-label="Liter" style={{ maxWidth: '6rem' }} />
          <input name="net" placeholder="Belopp exkl. moms" inputMode="decimal" required aria-label="Belopp" /><input type="date" name="day" defaultValue={t} aria-label="Datum" /><button>Bokför</button>
        </form>
      </>}
      {o.sales.length > 0 && <table className="small"><thead><tr><th>Datum</th><th>Tillverkning</th><th>Kanal</th><th>Köpare</th><th className="num">Liter</th><th className="num">Ren alkohol</th><th className="num">Netto</th></tr></thead>
        <tbody>{o.sales.map((s) => <tr key={s.id} className="dy-sale-row" data-channel={s.channel}><td>{s.day}</td><td>{s.batch}</td><td>{CHANNELS[s.channel]}</td><td>{s.buyer}</td><td className="num">{lit(s.liters)}</td><td className="num">{lit(s.lpa)}</td><td className="num">{kr(s.net)}</td></tr>)}</tbody></table>}
      <h2>Alkoholskatt</h2>
      {o.untaxed.length > 0 ? <form action={declareAction.bind(null, id)} className="row dy-declare">
        <select name="month" aria-label="Månad">{o.untaxed.map((m) => <option key={m}>{m}</option>)}</select>
        <label className="small">Kr per liter ren alkohol <input name="rate" defaultValue={String(SPIRIT_RATE).replace('.', ',')} inputMode="decimal" aria-label="Skattesats" style={{ maxWidth: '7rem' }} /></label><button>Bokför skatt</button>
      </form> : <p className="small muted">Ingen månad att deklarera.</p>}
      {o.taxes.length > 0 && <table className="small"><thead><tr><th>Månad</th><th className="num">Ren alkohol</th><th className="num">Skatt</th></tr></thead>
        <tbody>{o.taxes.map((x) => <tr key={x.month} className="dy-tax-row"><td>{x.month}</td><td className="num">{lit(x.lpa)}</td><td className="num">{kr(x.tax)}</td></tr>)}</tbody></table>}
    </div>
  );
}
