import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { overview } from '@/lib/services/nursery';
import { costAction, deliverAction, lotAction, orderAction, plantAction, wasteAction } from './actions';
const n1 = (n: number) => String(n).replace('.', ',');

export const dynamic = 'force-dynamic';

export default async function Plantskola({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const o = await overview(company.id);
  const id = company.id, t = today();
  const active = o.lots.filter((l) => l.left_qty > 0);
  return (
    <div style={{ maxWidth: 1300 }}>
      <h1>Plantskola och handelsträdgård</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Varje odlingsparti samlar sina kostnader och värderas till tillverkningskostnad. Svinn skrivs av med partiets genomsnittliga kostnad per planta. Förbeställningar reserverar plantor och tas emot med förskott;
        vid leverans faktureras resten med 25 % moms och kostnaden tas från partiet. Plantering hos privatpersoner ger RUT-avdrag på arbetet inom köparens gemensamma tak för ROT och RUT.</p>
      <h2>Odlingspartier</h2>
      <form action={lotAction.bind(null, id)} className="row np-lot">
        <input name="name" placeholder="Parti (t.ex. Rosor 2026)" maxLength={100} required aria-label="Parti" /><input name="qty" placeholder="Antal plantor" inputMode="numeric" required aria-label="Antal plantor" style={{ maxWidth: '7rem' }} />
        <input type="date" name="started_on" defaultValue={t} aria-label="Startat" /><button>Lägg till</button>
      </form>
      {o.lots.length > 0 && <table><thead><tr><th>Parti</th><th className="num">Kvar</th><th className="num">Reserverat</th><th className="num">Värde</th><th className="num">Per planta</th><th className="num">Svinn</th><th></th></tr></thead>
        <tbody>{o.lots.map((l) => <tr key={l.id} className="np-row" data-name={l.name}><td>{l.name} <span className="muted small">{l.started_on}</span></td><td className="num np-left">{l.left_qty}</td><td className="num">{l.reserved}</td>
          <td className="num np-value">{kr(l.value)}</td><td className="num">{kr(l.perPlant)}</td><td className="num np-svinn">{n1(l.svinn)} %</td>
          <td>{l.left_qty > 0 && <><form action={costAction.bind(null, id, l.id)} className="row np-cost"><input name="what" placeholder="Vad" maxLength={200} required aria-label="Vad" style={{ maxWidth: '8rem' }} />
            <input name="gross" placeholder="Inkl. moms" inputMode="decimal" required aria-label="Belopp" style={{ maxWidth: '7rem' }} /><select name="rate" aria-label="Momssats" defaultValue="25"><option value="25">25 %</option><option value="12">12 %</option><option value="6">6 %</option><option value="0">0 %</option></select>
            <input type="hidden" name="day" value={t} /><input type="hidden" name="bank_account" value="1930" /><button className="secondary">Kostnad</button></form>
            <form action={wasteAction.bind(null, id, l.id)} className="row np-waste"><input name="qty" placeholder="Antal" inputMode="numeric" required aria-label="Antal" style={{ maxWidth: '5rem' }} /><input name="reason" placeholder="Orsak" maxLength={200} required aria-label="Orsak" style={{ maxWidth: '8rem' }} />
              <input type="hidden" name="day" value={t} /><button className="secondary">Svinn</button></form></>}</td></tr>)}</tbody></table>}
      <h2>Förbeställningar</h2>
      <form action={orderAction.bind(null, id)} className="row np-order">
        <select name="lot_id" aria-label="Parti">{active.map((l) => <option key={l.id} value={l.id}>{l.name} ({l.left_qty - l.reserved} lediga)</option>)}</select>
        <input name="customer" placeholder="Kund" maxLength={200} required aria-label="Kund" /><input name="qty" placeholder="Antal" inputMode="numeric" required aria-label="Antal" style={{ maxWidth: '5rem' }} />
        <input name="gross" placeholder="Pris inkl. moms" inputMode="decimal" required aria-label="Pris" /><input name="deposit" placeholder="Förskott" inputMode="decimal" aria-label="Förskott" />
        <input type="hidden" name="ordered_on" value={t} /><label className="small">Leverans <input type="date" name="deliver_on" defaultValue={t} aria-label="Leverans" /></label>
        <input name="bank_account" defaultValue="1930" inputMode="numeric" aria-label="Bankkonto" style={{ maxWidth: '5rem' }} /><button>Beställ</button>
      </form>
      {o.orders.length > 0 && <table><thead><tr><th>Kund</th><th>Parti</th><th className="num">Antal</th><th className="num">Pris</th><th className="num">Förskott</th><th>Leverans</th></tr></thead>
        <tbody>{o.orders.map((r) => <tr key={r.id} className="np-ordered" data-customer={r.customer}><td>{r.customer}</td><td>{r.lot}</td><td className="num">{r.qty}</td><td className="num">{kr(r.gross)}</td><td className="num">{kr(r.deposit)}</td>
          <td>{r.delivered_on ? <span className="small">levererad {r.delivered_on}</span> : <>{r.late && <span className="bad np-late">Försenad {r.deliver_on} </span>}<form action={deliverAction.bind(null, id, r.id)} className="row np-deliver">
            <input type="hidden" name="date" value={t} /><button className="secondary">Levererad</button></form></>}</td></tr>)}</tbody></table>}
      <h2>Plantering hos kund</h2>
      <form action={plantAction.bind(null, id)} className="row np-plant">
        <input name="customer" placeholder="Kund" maxLength={200} required aria-label="Kund" /><input name="pnr" placeholder="Personnummer (RUT)" maxLength={20} aria-label="Personnummer" autoComplete="off" />
        <input name="labour" placeholder="Arbete inkl. moms" inputMode="decimal" required aria-label="Arbete" />
        <select name="lot_id" aria-label="Plantor från parti"><option value="">Inga plantor</option>{active.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select>
        <input name="qty" placeholder="Antal" inputMode="numeric" aria-label="Antal plantor" style={{ maxWidth: '5rem' }} /><input name="plants" placeholder="Plantor inkl. moms" inputMode="decimal" aria-label="Plantor" />
        <input type="date" name="day" defaultValue={t} aria-label="Datum" /><button>Fakturera</button>
      </form>
      {o.plantings.length > 0 && <table><thead><tr><th>Datum</th><th>Kund</th><th className="num">Arbete</th><th className="num">Plantor</th><th className="num">RUT</th></tr></thead>
        <tbody>{o.plantings.map((p) => <tr key={p.id} className="np-planting"><td>{p.day}</td><td>{p.customer}{p.pnr && <span className="muted small"> {p.pnr}</span>}</td><td className="num">{kr(p.labour)}</td><td className="num">{kr(p.plants)}</td><td className="num np-rut">{kr(p.rut)}</td></tr>)}</tbody></table>}
    </div>
  );
}
