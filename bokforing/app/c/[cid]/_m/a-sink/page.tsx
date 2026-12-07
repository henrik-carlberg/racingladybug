import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { overview } from '@/lib/services/artist-tax';
import { payeeAction, paymentAction, reportedAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function ArtistTax({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'payroll' });
  const o = await overview(company.id);
  const id = company.id;
  return (
    <div style={{ maxWidth: 1150 }}>
      <h1>Utländska artister och idrottare (A-SINK)</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Betalar du ersättning till en artist eller idrottare som bor utomlands drar du 15 % särskild inkomstskatt (öretal bortfaller) och redovisar den i arbetsgivardeklarationen för utbetalningsmånaden.
        Ersättning för nödvändiga resor, kost och logi är skattefri, liksom ersättning som är undantagen enligt skatteavtal. Arbetsgivaravgifter betalas för fysiska personer om de inte visar intyg A1 från hemlandet.
        Mottagaren behöver ett samordningsnummer.</p>
      <h2>Redovisning per månad</h2>
      <table className="small"><thead><tr><th>Period</th><th className="num">Utbetalningar</th><th className="num">A-SINK</th><th className="num">Arbetsgivaravgifter</th><th>Deklaration</th></tr></thead>
        <tbody>{o.periods.map((p) => <tr key={p.period} className="as-period" data-period={p.period}>
          <td>{p.period}</td><td className="num">{p.count}</td><td className="num as-tax">{kr(p.tax)}</td><td className="num">{kr(p.fee)}</td>
          <td>{p.reported ? <span className="good as-reported">Redovisad</span> : <><span className={p.late ? 'bad' : ''}>Senast {p.due}</span>
            <form action={reportedAction.bind(null, id, p.period)} className="row"><input type="date" name="reported_on" defaultValue={today()} aria-label="Redovisad" /><button className="secondary">Redovisad</button></form></>}</td></tr>)}
          {!o.periods.length && <tr><td colSpan={5} className="muted">Inga utbetalningar.</td></tr>}</tbody></table>
      <h2>Utbetalningar</h2>
      <table className="small"><thead><tr><th>Utbetald</th><th>Mottagare</th><th>Evenemang</th><th className="num">Ersättning</th><th className="num">Skatt</th><th className="num">Resor och logi</th><th></th></tr></thead>
        <tbody>{o.payments.map((p) => <tr key={p.id} className="as-payment" data-payee={p.payee}>
          <td>{p.paid_on}</td><td>{p.payee}<div className="muted">{o.labels[p.payee_kind]}{p.has_a1 ? ' · A1' : ''}</div></td><td>{p.event}<div className="muted">{p.performed_on}</div></td>
          <td className="num">{kr(p.fee)}</td><td className="num as-ptax">{kr(p.tax)}{p.exempt_reason ? <div className="muted">{p.exempt_reason}</div> : null}</td><td className="num">{kr(p.costs_paid)}</td>
          <td>{p.voucher_id ? <a href={`/c/${id}/verifikationer/${p.voucher_id}`}>verifikation</a> : null}</td></tr>)}
          {!o.payments.length && <tr><td colSpan={7} className="muted">Inga utbetalningar.</td></tr>}</tbody></table>
      {o.payees.length > 0 && <form action={paymentAction.bind(null, id)} className="card">
        <div className="row">
          <label>Mottagare<select name="payee_id">{o.payees.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.country})</option>)}</select></label>
          <label>Evenemang<input name="event" maxLength={200} required /></label>
          <label>Framträdande<input type="date" name="performed_on" defaultValue={today()} required /></label>
          <label>Utbetalning<input type="date" name="paid_on" defaultValue={today()} required /></label>
        </div>
        <div className="row">
          <label>Ersättning (kr)<input name="fee" inputMode="decimal" required /></label>
          <label>Resor och logi som du betalat (kr)<input name="costs_paid" inputMode="decimal" /></label>
          <label>Bankkonto<input name="bank_account" inputMode="numeric" defaultValue="1930" style={{ maxWidth: '5rem' }} /></label>
          <label className="row small"><input type="checkbox" name="has_a1" /> Intyg A1 från hemlandet</label>
        </div>
        <div className="row">
          <label className="row small"><input type="checkbox" name="exempt" /> Undantagen från A-SINK</label>
          <label>Skäl<input name="exempt_reason" maxLength={300} placeholder="T.ex. skatteavtal" /></label>
        </div>
        <button>Bokför utbetalning</button></form>}
      <h2>Mottagare</h2>
      <ul className="small">{o.payees.map((p) => <li key={p.id} className="as-payee">{p.name} – {o.labels[p.kind]}, {p.country}{p.tin ? `, ${p.tin}` : ''}</li>)}</ul>
      <form action={payeeAction.bind(null, id)} className="row card">
        <label>Namn<input name="name" maxLength={200} required /></label>
        <label>Typ<select name="kind">{Object.entries(o.labels).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <label>Land<input name="country" maxLength={2} required style={{ maxWidth: '4rem' }} /></label>
        <label>Födelsedatum<input type="date" name="birth_date" /></label>
        <label>Adress<input name="address" maxLength={300} /></label>
        <label>Samordningsnr/TIN<input name="tin" maxLength={40} /></label>
        <div><button>Lägg till mottagare</button></div></form>
    </div>
  );
}
