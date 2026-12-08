import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { overview } from '@/lib/services/foodtruck';
import { FEE_KINDS } from '@/lib/foodtruck';
import { countAction, dayAction, feeAction, placeAction, purchaseAction, wasteAction } from './actions';

export const dynamic = 'force-dynamic';
const MOVE: Record<string, string> = { purchase: 'Inköp', waste: 'Svinn', count: 'Inventering' };

export default async function Foodtruck({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const o = await overview(company.id);
  const id = company.id, t = today();
  const open = o.places.filter((p) => !p.fee_paid_on);
  const bank = <input name="bank_account" defaultValue="1930" inputMode="numeric" aria-label="Bankkonto" style={{ maxWidth: '5rem' }} />;
  return (
    <div style={{ maxWidth: 1300 }}>
      <h1>Foodtruck och evenemang</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Mat och glass säljs med 12 % moms, alkohol och övriga varor med 25 %. Arrangörens avgift är ett fast belopp eller en andel av försäljningen exklusive moms och faktureras med 25 % moms.
        Råvaror köps till lager; svinn och förbrukning vid inventering blir kostnad. Jämförelsen visar vilka platser som lönar sig efter avgiften.</p>
      <h2>Platser och evenemang</h2>
      <form action={placeAction.bind(null, id)} className="row fk-place">
        <input name="name" placeholder="Plats eller evenemang" maxLength={100} required aria-label="Plats eller evenemang" />
        <select name="fee_kind" aria-label="Avgift">{Object.entries(FEE_KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        <input name="fixed_fee" placeholder="Fast avgift exkl. moms" inputMode="decimal" aria-label="Fast avgift" /><input name="share" placeholder="Andel %" inputMode="decimal" aria-label="Andel" style={{ maxWidth: '6rem' }} /><button>Lägg till</button>
      </form>
      {o.places.length > 0 && <table><thead><tr><th>Plats</th><th>Avgift</th><th className="num">Dagar</th><th className="num">Försäljning netto</th><th className="num">Per dag</th><th className="num">Avgift netto</th><th className="num">Efter avgift</th><th></th></tr></thead>
        <tbody>{o.places.map((p) => <tr key={p.id} className="fk-place-row" data-name={p.name} data-due={p.feeDue ? '1' : '0'}><td>{p.name}</td>
          <td>{p.fee_kind === 'share' ? `${String(p.share / 10).replace('.', ',')} %` : FEE_KINDS[p.fee_kind]}</td><td className="num">{p.days}</td><td className="num fk-net">{kr(p.net)}</td>
          <td className="num">{kr(p.perDay)}</td><td className="num fk-fee">{kr(p.fee)}</td><td className="num fk-after">{kr(p.afterFee)}</td>
          <td>{p.fee_paid_on ? `Avräknad ${p.fee_paid_on}` : p.fee_kind !== 'none' && p.days > 0 && <form action={feeAction.bind(null, id, p.id)} className="row fk-fee-form">
            <input type="date" name="date" defaultValue={t} aria-label="Betald" />{bank}<button className="small">Bokför avgift</button></form>}</td></tr>)}</tbody></table>}
      {open.length > 0 && <>
        <h2>Dagskassa</h2>
        <form action={dayAction.bind(null, id)} className="row fk-day">
          <select name="place_id" aria-label="Plats">{open.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
          <input name="food" placeholder="Mat och glass inkl. moms" inputMode="decimal" aria-label="Mat och glass" /><input name="goods" placeholder="Alkohol och varor inkl. moms" inputMode="decimal" aria-label="Alkohol och varor" />
          <input type="date" name="day" defaultValue={t} aria-label="Datum" />{bank}<button>Bokför</button>
        </form>
      </>}
      {o.days.length > 0 && <table className="small"><thead><tr><th>Datum</th><th>Plats</th><th className="num">Mat 12 %</th><th className="num">Varor 25 %</th></tr></thead>
        <tbody>{o.days.map((d) => <tr key={d.id} className="fk-day-row"><td>{d.day}</td><td>{d.place}</td><td className="num">{kr(d.food)}</td><td className="num">{kr(d.goods)}</td></tr>)}</tbody></table>}
      <h2>Råvarulager</h2>
      <p className="small">Bokfört lager: <strong className="fk-stock">{kr(o.stock)} kr</strong></p>
      <form action={purchaseAction.bind(null, id)} className="row fk-purchase">
        <input name="what" placeholder="Vad" maxLength={200} required aria-label="Vad" /><input name="gross" placeholder="Belopp inkl. moms" inputMode="decimal" required aria-label="Belopp" />
        <select name="rate" defaultValue="12" aria-label="Momssats"><option value="12">12 %</option><option value="25">25 %</option><option value="6">6 %</option><option value="0">0 %</option></select>
        <input type="date" name="day" defaultValue={t} aria-label="Datum" />{bank}<button>Bokför inköp</button>
      </form>
      <form action={wasteAction.bind(null, id)} className="row fk-waste">
        <input name="what" placeholder="Vad" maxLength={200} required aria-label="Vad" /><input name="cost" placeholder="Värde" inputMode="decimal" required aria-label="Värde" /><input type="date" name="day" defaultValue={t} aria-label="Datum" /><button>Bokför svinn</button>
      </form>
      <form action={countAction.bind(null, id)} className="row fk-count">
        <input name="counted" placeholder="Räknat lagervärde" inputMode="decimal" aria-label="Räknat lagervärde" /><input type="date" name="day" defaultValue={t} aria-label="Datum" /><button>Bokför inventering</button>
      </form>
      {o.moves.length > 0 && <table className="small"><thead><tr><th>Datum</th><th>Typ</th><th>Vad</th><th className="num">Belopp</th></tr></thead>
        <tbody>{o.moves.map((m) => <tr key={m.id} className="fk-move-row" data-kind={m.kind}><td>{m.day}</td><td>{MOVE[m.kind]}</td><td>{m.what}</td><td className="num">{kr(m.amount)}</td></tr>)}</tbody></table>}
    </div>
  );
}
