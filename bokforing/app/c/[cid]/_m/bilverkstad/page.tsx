import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { overview } from '@/lib/services/car-workshop';
import { deliverAction, finishAction, lineAction, openAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function Bilverkstad({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const o = await overview(company.id);
  const id = company.id, t = today();
  return (
    <div style={{ maxWidth: 1250 }}>
      <h1>Bilverkstad</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Reservdelar som plockas till en arbetsorder flyttas från lagret till pågående arbete. När bilen lämnas ut faktureras arbete och delar med 25 % moms
        och det pågående arbetet kostnadsförs. Garantiarbeten faktureras tillverkaren. En bil kan inte lämnas ut förrän arbetsordern markerats som färdig.</p>
      <div className="row small"><span>Pågående arbete (delar) <b className="bv-wip">{kr(o.wip)}</b> kr</span></div>
      <form action={openAction.bind(null, id)} className="row bv-new">
        <input name="reg_no" placeholder="Reg.nr" maxLength={12} required aria-label="Registreringsnummer" style={{ maxWidth: '7rem' }} />
        <input name="customer" placeholder="Kund" maxLength={200} required aria-label="Kund" />
        <input name="complaint" placeholder="Arbete / felbeskrivning" maxLength={500} aria-label="Felbeskrivning" />
        <input type="date" name="opened_on" defaultValue={t} aria-label="Datum" />
        <label className="row"><input type="checkbox" name="warranty" /> Garanti</label>
        <button>Öppna arbetsorder</button>
      </form>
      {o.orders.map((x) => <section key={x.id} className="card bv-order" data-reg={x.reg_no} style={{ marginTop: '1rem' }}>
        <div className="row"><b>{x.reg_no}</b><span>{x.customer}</span>{x.warranty && <span className="badge">Garanti</span>}<span className="muted">{x.complaint}</span><span className="muted">öppnad {x.opened_on}</span></div>
        <table className="small"><thead><tr><th>Typ</th><th>Beskrivning</th><th className="num">Pris exkl. moms</th><th className="num">Inköp</th></tr></thead>
          <tbody>{x.lines.map((l) => <tr key={l.id}><td>{l.kind === 'labour' ? 'Arbete' : 'Reservdel'}</td><td>{l.description}</td><td className="num">{kr(l.amount)}</td><td className="num">{l.cost ? kr(l.cost) : ''}</td></tr>)}
            <tr><td colSpan={2}><b>Summa</b></td><td className="num bv-sum"><b>{kr(x.labour + x.parts)}</b></td><td className="num">{kr(x.cost)}</td></tr></tbody></table>
        {x.delivered_on ? <span className="good">Utlämnad {x.delivered_on}</span> : <div className="row">
          {!x.finished_on && <form action={lineAction.bind(null, id, x.id)} className="row bv-line">
            <select name="kind" aria-label="Typ"><option value="labour">Arbete</option><option value="parts">Reservdel</option></select>
            <input name="description" placeholder="Beskrivning" maxLength={200} required aria-label="Beskrivning" />
            <input name="amount" placeholder="Pris exkl. moms (kr)" inputMode="decimal" required aria-label="Pris" />
            <input name="cost" placeholder="Inköpspris del (kr)" inputMode="decimal" aria-label="Inköpspris" />
            <input type="hidden" name="date" value={t} /><button className="secondary">Lägg till rad</button></form>}
          {!x.finished_on ? <form action={finishAction.bind(null, id, x.id)}><input type="hidden" name="date" value={t} /><button className="secondary">Färdig</button></form>
            : <><span>Färdig {x.finished_on}</span><form action={deliverAction.bind(null, id, x.id)}><input type="hidden" name="date" value={t} /><button>Lämna ut och fakturera</button></form></>}
        </div>}
      </section>)}
      {!o.orders.length && <p className="muted">Inga arbetsordrar.</p>}
    </div>
  );
}
