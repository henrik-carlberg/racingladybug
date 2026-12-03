import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { GREEN_RATES } from '@/lib/green-tech';
import { overview } from '@/lib/services/green-tech';
import { paidAction, receivedAction, registerAction, requestedAction } from './actions';

export const dynamic = 'force-dynamic';

const STATE: Record<string, string> = { unpaid: 'Väntar på kundens betalning', to_request: 'Begär utbetalning', requested: 'Begärd', received: 'Utbetald' };

export default async function GreenTech({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'invoicing' });
  const o = await overview(company.id);
  const id = company.id;
  return (
    <div style={{ maxWidth: 1150 }}>
      <h1>Grön teknik på fakturan</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Skattereduktion för installation av {Object.values(GREEN_RATES).map((r) => `${r.label.toLowerCase()} (${r.pct} %)`).join(', ')} – på kostnaden för arbete och material, högst {kr(o.max)} kr per person och år.
        Avdraget görs direkt på kundens faktura och du begär utbetalning från Skatteverket senast 31 januari året efter att kunden har betalat. Samma arbete kan inte ge både grön teknik och ROT.</p>
      <div className="row">
        <div className={`card stat ${o.toRequest ? 'warn' : ''}`}><div className="label">Att begära</div><div className="value gt-torequest">{kr(o.toRequest)}</div></div>
        <div className={`card stat ${o.late ? 'bad' : ''}`}><div className="label">Försenade</div><div className="value gt-late">{o.late}</div></div>
      </div>
      <table className="small"><thead><tr><th>Faktura</th><th>Köpare</th><th>Installation</th><th className="num">Kostnad</th><th className="num">Avdrag</th><th className="num">Kunden betalar</th><th>Status</th></tr></thead>
        <tbody>{o.rows.map((r) => <tr key={r.id} className="gt-row" data-state={r.state} data-buyer={r.buyer_name}>
          <td><a href={`/c/${id}/fakturor/${r.invoice_id}`}>{r.number}</a> {r.customer}</td>
          <td>{r.buyer_name}<div className="muted">{r.buyer_pnr.slice(0, 8)}-{r.buyer_pnr.slice(8)}</div></td>
          <td>{r.label}<div className="muted">{r.installed_on}{r.property ? ` · ${r.property}` : ''}</div></td>
          <td className="num">{kr(r.cost)}</td><td className="num gt-reduction">{kr(r.reduction)}</td><td className="num">{kr(r.customerPart)}</td>
          <td><span className={r.late ? 'bad' : ''}>{STATE[r.state]}</span>{r.deadline && r.state === 'to_request' ? <div className="muted">senast {r.deadline}</div> : null}
            {r.state === 'unpaid' && <form action={paidAction.bind(null, id, r.id)} className="row"><input type="date" name="paid_on" defaultValue={today()} aria-label="Betaldatum" /><button className="secondary">Kunden har betalat</button></form>}
            {r.state === 'to_request' && <form action={requestedAction.bind(null, id, r.id)} className="row"><input type="date" name="requested_on" defaultValue={today()} aria-label="Ansökningsdatum" /><button className="secondary">Utbetalning begärd</button></form>}
            {r.state === 'requested' && <form action={receivedAction.bind(null, id, r.id)} className="row"><input type="date" name="received_on" defaultValue={today()} aria-label="Utbetalningsdatum" />
              <select name="account" aria-label="Konto"><option value="1630">1630 Skattekonto</option><option value="1930">1930 Bank</option></select><button className="secondary">Bokför utbetalning</button></form>}
            {r.state === 'received' && r.received_voucher_id ? <div><a href={`/c/${id}/verifikationer/${r.received_voucher_id}`}>verifikation</a></div> : null}</td></tr>)}
          {!o.rows.length && <tr><td colSpan={7} className="muted">Inga installationer registrerade.</td></tr>}</tbody></table>
      <h2>Registrera installation</h2>
      {o.invoices.length ? <form action={registerAction.bind(null, id)} className="card">
        <div className="row">
          <label>Faktura<select name="invoice_id" required>{o.invoices.map((i) => <option key={i.id} value={i.id}>{i.number} {i.customer} ({kr(i.total)} kr)</option>)}</select></label>
          <label>Typ<select name="category">{Object.entries(GREEN_RATES).map(([k, v]) => <option key={k} value={k}>{v.label} ({v.pct} %)</option>)}</select></label>
          <label>Installerad<input type="date" name="installed_on" defaultValue={today()} required /></label>
        </div>
        <div className="row">
          <label>Köpare<input name="buyer_name" maxLength={200} required /></label>
          <label>Personnummer<input name="buyer_pnr" placeholder="ÅÅÅÅMMDDNNNN" required /></label>
          <label>Fastighet<input name="property" maxLength={200} placeholder="Fastighetsbeteckning" /></label>
          <label>Arbete och material inkl. moms (kr)<input name="cost" inputMode="decimal" required /></label>
        </div>
        <button>Registrera och bokför avdraget</button>
      </form> : <p className="muted">Det finns inga bokförda, obetalda fakturor att registrera grön teknik på.</p>}
    </div>
  );
}
