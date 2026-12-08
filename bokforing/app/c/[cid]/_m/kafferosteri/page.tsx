import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { overview } from '@/lib/services/coffee';
import { COVER_DAYS, SUPPLIERS } from '@/lib/coffee';
import { lotAction, roastAction, saleAction } from './actions';
const kg = (n: number) => String(n).replace('.', ',');

export const dynamic = 'force-dynamic';

export default async function Kafferosteri({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const o = await overview(company.id);
  const id = company.id, t = today();
  return (
    <div style={{ maxWidth: 1250 }}>
      <h1>Kafferosteri</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Råkaffe från ett annat EU-land bokförs som unionsinternt förvärv med 12 % moms som både redovisas och dras av; svenskt råkaffe köps med 12 % moms. Rostat kaffe säljs med 12 % moms.
        Lagret följs i kilo – en varning visas när råkaffet räcker kortare än {COVER_DAYS} dagar med senaste månadens rostning.</p>
      <div className="row" style={{ gap: '2rem' }}>
        <div><div className="muted small">Råkaffe i lager</div><strong className="cr-green">{kg(o.stock.green)} kg</strong>{o.cover != null && <span className={o.low ? 'bad cr-low' : 'muted'}> räcker {o.cover} dagar</span>}</div>
        <div><div className="muted small">Rostat kaffe i lager</div><strong className="cr-roasted">{kg(o.stock.roasted)} kg</strong></div>
        <div><div className="muted small">Råvarukostnad per rostat kilo</div><strong className="cr-cost">{o.stock.perRoasted != null ? `${kr(o.stock.perRoasted)} kr` : '–'}</strong></div>
      </div>
      <h2>Köp råkaffe</h2>
      <form action={lotAction.bind(null, id)} className="row cr-lot">
        <input name="supplier" placeholder="Leverantör" maxLength={200} required aria-label="Leverantör" />
        <select name="kind" aria-label="Typ av leverantör">{Object.entries(SUPPLIERS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        <input name="origin" placeholder="Ursprung" maxLength={100} aria-label="Ursprung" /><input name="kg" placeholder="Kilo" inputMode="decimal" required aria-label="Kilo" />
        <input name="net" placeholder="Belopp exkl. moms" inputMode="decimal" required aria-label="Belopp" /><input type="date" name="day" defaultValue={t} aria-label="Inköpsdatum" />
        <input name="bank_account" defaultValue="1930" inputMode="numeric" aria-label="Bankkonto" style={{ maxWidth: '5rem' }} /><button>Bokför inköp</button>
      </form>
      <h2>Rostning</h2>
      <form action={roastAction.bind(null, id)} className="row cr-roast">
        <input name="green_kg" placeholder="Råkaffe in (kg)" inputMode="decimal" required aria-label="Råkaffe in" /><input name="roasted_kg" placeholder="Rostat ut (kg)" inputMode="decimal" required aria-label="Rostat ut" />
        <input name="profile" placeholder="Rostprofil" maxLength={100} aria-label="Rostprofil" /><input type="date" name="day" defaultValue={t} aria-label="Rostdatum" /><button>Registrera rostning</button>
      </form>
      {o.roasts.length > 0 && <table><thead><tr><th>Datum</th><th>Profil</th><th className="num">Råkaffe</th><th className="num">Rostat</th><th className="num">Svinn</th></tr></thead>
        <tbody>{o.roasts.map((r) => <tr key={r.id} className="cr-roast-row"><td>{r.day}</td><td>{r.profile}</td><td className="num">{kg(r.green_kg)} kg</td><td className="num">{kg(r.roasted_kg)} kg</td><td className="num cr-loss">{kg(r.loss)} %</td></tr>)}</tbody></table>}
      <h2>Sälj rostat kaffe</h2>
      <form action={saleAction.bind(null, id)} className="row cr-sale">
        <input name="buyer" placeholder="Köpare" maxLength={200} required aria-label="Köpare" /><input name="kg" placeholder="Kilo" inputMode="decimal" required aria-label="Kilo" />
        <input name="net" placeholder="Belopp exkl. moms" inputMode="decimal" required aria-label="Belopp" /><input type="date" name="day" defaultValue={t} aria-label="Fakturadatum" /><button>Fakturera</button>
      </form>
      {o.lots.length > 0 && <><h2>Inköp</h2><table><thead><tr><th>Datum</th><th>Leverantör</th><th>Ursprung</th><th className="num">Kilo</th><th className="num">Belopp</th><th className="num">Moms</th></tr></thead>
        <tbody>{o.lots.map((l) => <tr key={l.id} className="cr-lot-row"><td>{l.day}</td><td>{l.supplier}{l.kind === 'eu' && <span className="muted small"> EU-förvärv</span>}</td><td>{l.origin}</td><td className="num">{kg(l.kg)}</td><td className="num">{kr(l.net)}</td><td className="num">{kr(l.vat)}</td></tr>)}</tbody></table></>}
      {o.sales.length > 0 && <><h2>Försäljning</h2><table><thead><tr><th>Datum</th><th>Köpare</th><th className="num">Kilo</th><th className="num">Belopp</th></tr></thead>
        <tbody>{o.sales.map((s) => <tr key={s.id}><td>{s.day}</td><td>{s.buyer}</td><td className="num">{kg(s.kg)}</td><td className="num">{kr(s.net)}</td></tr>)}</tbody></table></>}
    </div>
  );
}
