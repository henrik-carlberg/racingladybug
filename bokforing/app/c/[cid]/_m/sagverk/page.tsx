import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { overview } from '@/lib/services/sawmill';
import { MEASURE_DAYS, PRODUCTS } from '@/lib/sawmill';
import { batchAction, deliverAction, measureAction, sellAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function Sagverk({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const o = await overview(company.id);
  const id = company.id, t = today();
  const m3 = (n: number) => String(Math.round(n * 100) / 100).replace('.', ',');
  return (
    <div style={{ maxWidth: 1250 }}>
      <h1>Sågverk</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Timmer avräknas per m³fub efter inmätning – med 25 % moms från momsregistrerade skogsägare och utan moms från privata säljare som inte är momsregistrerade. Leveranser som inte är inmätta
        inom {MEASURE_DAYS} dagar markeras. Sågade trävaror och biprodukter säljs med 25 % moms. Lager: timmer <span className="sw-logs">{m3(o.stock.logs)}</span> m³fub, sågat <span className="sw-sawn">{m3(o.stock.sawn)}</span> m³.</p>
      <h2>Timmerleverans</h2>
      <form action={deliverAction.bind(null, id)} className="row sw-deliver">
        <input name="seller" placeholder="Skogsägare" maxLength={200} required aria-label="Säljare" /><label className="small"><input type="checkbox" name="registered" /> Momsregistrerad</label>
        <input type="date" name="delivered_on" defaultValue={t} aria-label="Leveransdag" /><button>Registrera leverans</button>
      </form>
      {o.deliveries.length > 0 && <table><thead><tr><th>Leverans</th><th>Säljare</th><th>Inmätning</th></tr></thead>
        <tbody>{o.deliveries.map((d) => <tr key={d.id} className="sw-row" data-seller={d.seller}>
          <td>{d.delivered_on}</td><td>{d.seller}{!d.registered && <span className="muted small"> ej momsregistrerad</span>}</td>
          <td>{d.measured_on ? <span className="good small">{m3(d.m3 ?? 0)} m³fub {d.measured_on}: {kr(d.net ?? 0)} kr</span> : <>{d.late && <span className="bad sw-late">Ej inmätt </span>}
            <form action={measureAction.bind(null, id, d.id)} className="row sw-measure" style={{ display: 'inline-flex' }}><input name="m3" placeholder="m³fub" inputMode="decimal" aria-label="Volym" style={{ maxWidth: '6rem' }} />
              <input name="price" placeholder="Pris/m³fub exkl. moms" inputMode="decimal" aria-label="Pris" style={{ maxWidth: '9rem' }} /><input name="bank_account" defaultValue="1930" inputMode="numeric" aria-label="Bankkonto" style={{ maxWidth: '5rem' }} />
              <input type="hidden" name="date" value={t} /><button className="secondary">Mät in</button></form></>}</td>
        </tr>)}</tbody></table>}
      <div className="row" style={{ alignItems: 'flex-start', gap: '2rem' }}>
        <div><h2>Sågning</h2><form action={batchAction.bind(null, id)} className="row sw-batch">
          <input name="logs_m3" placeholder="Timmer m³fub" inputMode="decimal" required aria-label="Timmer" style={{ maxWidth: '7rem' }} /><input name="sawn_m3" placeholder="Sågat m³" inputMode="decimal" required aria-label="Sågat" style={{ maxWidth: '7rem' }} />
          <input type="date" name="day" defaultValue={t} aria-label="Datum" /><button className="secondary">Registrera</button></form>
          {o.batches.length > 0 && <table><tbody>{o.batches.map((b) => <tr key={b.id} className="sw-b"><td>{b.day}</td><td className="num">{m3(b.logs_m3)} → {m3(b.sawn_m3)}</td><td className="num sw-yield">{String(b.yield).replace('.', ',')} %</td></tr>)}</tbody></table>}</div>
        <div><h2>Försäljning</h2><form action={sellAction.bind(null, id)} className="row sw-sell">
          <select name="product" aria-label="Produkt">{Object.entries(PRODUCTS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
          <input name="buyer" placeholder="Köpare" maxLength={200} required aria-label="Köpare" /><input name="m3" placeholder="m³" inputMode="decimal" required aria-label="Volym" style={{ maxWidth: '6rem' }} />
          <input name="net" placeholder="Belopp exkl. moms" inputMode="decimal" required aria-label="Belopp" /><input type="date" name="day" defaultValue={t} aria-label="Datum" /><button className="secondary">Fakturera</button></form></div>
      </div>
    </div>
  );
}
