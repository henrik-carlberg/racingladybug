import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { overview } from '@/lib/services/installation';
import { KINDS, ON_CALL_PCT, STALE_DAYS } from '@/lib/installation';
import { invoiceAction, lineAction, orderAction, wipAction } from './actions';

export const dynamic = 'force-dynamic';
const KIND_LABEL = { hours: 'Timmar', material: 'Material', travel: 'Resa' } as const;

export default async function Installation({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const o = await overview(company.id);
  const id = company.id, t = today();
  return (
    <div style={{ maxWidth: 1250 }}>
      <h1>Installation (el och VVS)</h1>
      <Flash searchParams={searchParams} />
      <p className="small">En serviceorder samlar timmar, material och resor. Jourtimmar får {ON_CALL_PCT} % påslag och material säljs med orderns påslag. Privatpersoner får ROT-avdrag på arbetet,
        byggföretag faktureras med omvänd byggmoms. Ordrar utan ny rad på {STALE_DAYS} dagar markeras, och ofakturerat arbete värderas vid månadsskiftet.</p>
      <h2>Ny serviceorder</h2>
      <form action={orderAction.bind(null, id)} className="row in-new">
        <input name="customer" placeholder="Kund" maxLength={200} required aria-label="Kund" />
        <select name="kind" defaultValue="private" aria-label="Kundtyp">{Object.entries(KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        <input name="property" placeholder="Fastighetsbeteckning (ROT)" maxLength={200} aria-label="Fastighetsbeteckning" />
        <input name="pnr" placeholder="Köparens personnummer (ROT)" maxLength={15} aria-label="Personnummer" autoComplete="off" />
        <input name="rate" placeholder="Timpris exkl. moms (kr)" inputMode="decimal" required aria-label="Timpris" />
        <input name="markup_pct" defaultValue="15" inputMode="numeric" aria-label="Materialpåslag (%)" style={{ maxWidth: '5rem' }} />
        <input type="date" name="created_on" defaultValue={t} aria-label="Startdatum" />
        <button>Skapa order</button>
      </form>
      {o.orders.map((x) => <div key={x.id} className="card in-order" data-customer={x.customer} style={{ marginBottom: '1rem' }}>
        <h3>Order {x.id}: {x.customer} <span className="muted small">{KINDS[x.kind]}{x.property && ` · ${x.property}`}{x.pnr && ` · ${x.pnr}`} · {kr(x.rate)} kr/tim · påslag {x.markup_pct} %</span></h3>
        <table className="small"><thead><tr><th>Dag</th><th>Typ</th><th>Beskrivning</th><th className="num">Timmar</th><th className="num">Belopp</th></tr></thead>
          <tbody>{x.lines.map((ln) => <tr key={ln.id}><td>{ln.day}</td><td>{KIND_LABEL[ln.kind]}{ln.on_call && ' (jour)'}</td><td>{ln.description}</td><td className="num">{ln.kind === 'hours' ? String(ln.qty).replace('.', ',') : ''}</td>
            <td className="num">{ln.kind === 'hours' ? '' : kr(ln.amount)}</td></tr>)}</tbody></table>
        <p className="small">Arbete {kr(x.sum.labour)} · material {kr(x.sum.material)} · resor {kr(x.sum.travel)} · summa exkl. moms <strong className="in-net">{kr(x.sum.net)}</strong> kr
          {x.stale && <span className="bad"> Ingen ny rad på {STALE_DAYS} dagar</span>}</p>
        {x.invoiced_on ? <p className="good small">Fakturerad {x.invoiced_on}{x.rot ? ` · ROT ${kr(x.rot)} kr` : ''}</p> : <>
          <form action={lineAction.bind(null, id, x.id)} className="row in-line">
            <select name="kind" defaultValue="hours" aria-label="Typ"><option value="hours">Timmar</option><option value="material">Material</option><option value="travel">Resa</option></select>
            <input name="qty" placeholder="Timmar" inputMode="decimal" aria-label="Timmar" style={{ maxWidth: '6rem' }} />
            <input name="amount" placeholder="Inköpspris/resa exkl. moms (kr)" inputMode="decimal" aria-label="Belopp" />
            <input name="description" placeholder="Beskrivning" maxLength={200} aria-label="Beskrivning" />
            <label className="small"><input type="checkbox" name="on_call" /> Jour</label>
            <input type="date" name="day" defaultValue={t} aria-label="Datum" /><button className="secondary">Lägg till rad</button>
          </form>
          <form action={invoiceAction.bind(null, id, x.id)} className="row in-invoice"><input type="hidden" name="date" value={t} /><button>Fakturera order</button></form></>}
      </div>)}
      {!o.orders.length && <p className="muted">Inga serviceordrar.</p>}
      <h2>Pågående arbeten</h2>
      <form action={wipAction.bind(null, id)} className="row in-wip">
        <input name="month" defaultValue={o.nextWip} aria-label="Månad" style={{ maxWidth: '7rem' }} /><button className="secondary">Värdera månaden</button>
      </form>
      <table className="small"><thead><tr><th>Månad</th><th className="num">Värde</th><th className="num">Ändring</th></tr></thead>
        <tbody>{o.wip.map((w) => <tr key={w.month} className="in-wiprow"><td>{w.month}</td><td className="num">{kr(w.value)}</td><td className="num">{kr(w.delta)}</td></tr>)}</tbody></table>
    </div>
  );
}
