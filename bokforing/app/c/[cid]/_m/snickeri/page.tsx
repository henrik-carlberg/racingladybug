import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { overview } from '@/lib/services/joinery';
import { advanceAction, buyAction, deliverAction, issueAction, orderAction, wasteAction, workAction } from './actions';

export const dynamic = 'force-dynamic';
const h = (n: number) => String(n).replace('.', ',');

export default async function Joinery({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const o = await overview(company.id);
  const id = company.id, t = today();
  const bank = <input name="bank_account" defaultValue="1930" inputMode="numeric" aria-label="Bankkonto" style={{ maxWidth: '5rem' }} />;
  return (
    <div style={{ maxWidth: 1300 }}>
      <h1>Snickeri och möbeltillverkning</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Kundorder med avtalat pris exkl. moms. Förskott beskattas när de tas emot. Material från lagret och egna timmar samlas på ordern som pågående arbete
        och förs till kostnad sålda order vid leveransen, då resten faktureras och förskottet räknas av. Täckningsbidrag per order.</p>
      <h2>Ny order</h2>
      <form action={orderAction.bind(null, id)} className="row sn-order">
        <input name="customer" placeholder="Kund" maxLength={200} required aria-label="Kund" /><input name="title" placeholder="Order, t.ex. Ekbord" maxLength={200} required aria-label="Order" />
        <input name="price" placeholder="Pris exkl. moms" inputMode="decimal" required aria-label="Pris" /><label className="small">Leverans <input type="date" name="due_on" defaultValue={t} aria-label="Leverans" /></label><button>Registrera</button>
      </form>
      {o.open.map((r) => <div key={r.id} className="card sn-open" data-title={r.title} style={{ marginBottom: '.75rem' }}>
        <strong>{r.title}</strong> <span className="small">{r.customer} · pris {kr(r.price)} kr · förskott {kr(r.advance)} kr · material {kr(r.material)} kr · arbete {h(r.hours)} h {kr(r.work)} kr · leverans {r.due_on}{r.late && <span className="warn"> försenad</span>}</span>
        <form action={advanceAction.bind(null, id, r.id)} className="row sn-advance"><input name="gross" placeholder="Förskott inkl. moms" inputMode="decimal" required aria-label="Förskott" /><input type="date" name="day" defaultValue={t} aria-label="Betald" />{bank}<button className="small">Bokför förskott</button></form>
        <form action={issueAction.bind(null, id, r.id)} className="row sn-issue"><input name="what" placeholder="Material" maxLength={200} required aria-label="Material" /><input name="amount" placeholder="Värde" inputMode="decimal" required aria-label="Värde" /><input type="date" name="day" defaultValue={t} aria-label="Datum" /><button className="small">Ta från lager</button></form>
        <form action={workAction.bind(null, id, r.id)} className="row sn-work"><input name="hours" placeholder="Timmar" inputMode="decimal" required aria-label="Timmar" style={{ maxWidth: '6rem' }} /><input name="rate" placeholder="Timkostnad" inputMode="decimal" required aria-label="Timkostnad" /><input type="date" name="day" defaultValue={t} aria-label="Datum" /><button className="small">Bokför timmar</button></form>
        <form action={deliverAction.bind(null, id, r.id)} className="row sn-deliver"><input type="date" name="day" defaultValue={t} aria-label="Levererad" /><button className="small">Levererad</button></form>
      </div>)}
      {o.delivered.length > 0 && <table><thead><tr><th>Order</th><th>Kund</th><th>Levererad</th><th className="num">Pris</th><th className="num">Kostnad</th><th className="num">Täckningsbidrag</th></tr></thead>
        <tbody>{o.delivered.map((r) => <tr key={r.id} className="sn-done-row" data-title={r.title}><td>{r.title}</td><td>{r.customer}</td><td>{r.delivered_on}</td><td className="num">{kr(r.price)}</td><td className="num">{kr(r.cost)}</td><td className="num sn-margin">{kr(r.margin)}</td></tr>)}</tbody></table>}
      <h2>Lager virke och beslag</h2>
      <p>Lagervärde <strong className="sn-stock">{kr(o.stock)}</strong> kr</p>
      <form action={buyAction.bind(null, id)} className="row sn-buy">
        <input name="what" placeholder="Material" maxLength={200} required aria-label="Material" /><input name="gross" placeholder="Belopp inkl. moms" inputMode="decimal" required aria-label="Belopp" />
        <select name="rate" aria-label="Moms"><option value="25">25 %</option><option value="0">0 %</option></select><input type="date" name="day" defaultValue={t} aria-label="Datum" />{bank}<button>Bokför inköp</button>
      </form>
      <form action={wasteAction.bind(null, id)} className="row sn-waste">
        <input name="what" placeholder="Svinn" maxLength={200} required aria-label="Svinn" /><input name="amount" placeholder="Värde" inputMode="decimal" required aria-label="Värde" /><input type="date" name="day" defaultValue={t} aria-label="Datum" /><button>Bokför svinn</button>
      </form>
      {o.moves.length > 0 && <table className="small"><thead><tr><th>Datum</th><th>Händelse</th><th>Material</th><th className="num">Värde</th></tr></thead>
        <tbody>{o.moves.map((m) => <tr key={m.id}><td>{m.day}</td><td>{m.kind === 'purchase' ? 'Inköp' : m.kind === 'issue' ? 'Till order' : 'Svinn'}</td><td>{m.what}</td><td className="num">{kr(m.amount)}</td></tr>)}</tbody></table>}
    </div>
  );
}
