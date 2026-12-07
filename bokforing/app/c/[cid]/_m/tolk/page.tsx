import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { overview } from '@/lib/services/interpreting';
import { fTaxAction, interpreterAction, invoiceAction, jobAction } from './actions';

export const dynamic = 'force-dynamic';
const h = (n: number) => String(n).replace('.', ',');

export default async function Interpreting({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const o = await overview(company.id);
  const id = company.id;
  const t = today();
  return (
    <div style={{ maxWidth: 1250 }}>
      <h1>Tolkförmedling</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Tolktjänster är momspliktiga med 25 %. Arvodet räknas per timme, tidsspillan (väntan och restid) ersätts med halva timpriset och resekostnader vidarefaktureras.
        Frilanstolkar ska ha F-skatt som ni kontrollerat – saknas den ska ni dra skatt och betala arbetsgivaravgifter. Anställda tolkar får lön via lönemodulen.</p>
      <div className="row small"><span>Fakturerat <b className="tk-net">{kr(o.total.net)}</b> kr</span><span>Täckningsbidrag <b className="tk-tb">{kr(o.total.tb)}</b> kr</span></div>
      <h2>Tolkar</h2>
      <table className="small"><thead><tr><th>Tolk</th><th>Språk</th><th>Form</th><th className="num">Kostnad/h</th><th>F-skatt</th></tr></thead>
        <tbody>{o.interpreters.map((i) => <tr key={i.id} className="tk-interp" data-name={i.name} data-ftax={i.fTaxOk ? '1' : '0'}>
          <td><b>{i.name}</b></td><td>{i.languages}</td><td>{i.label}</td><td className="num">{kr(i.hourly_cost)}</td>
          <td>{i.kind === 'employee' ? <span className="muted">Lön</span> : i.fTaxOk ? <span className="good">Kontrollerad {i.f_tax_checked_on}</span> :
            <form action={fTaxAction.bind(null, id, i.id)}><span className="bad">{i.f_tax_checked_on ? `Senast ${i.f_tax_checked_on}` : 'Inte kontrollerad'}</span> <button className="secondary">Markera kontrollerad</button></form>}</td></tr>)}
          {!o.interpreters.length && <tr><td colSpan={5} className="muted">Inga tolkar.</td></tr>}</tbody></table>
      <form action={interpreterAction.bind(null, id)} className="row">
        <input name="name" placeholder="Namn" maxLength={200} required aria-label="Namn" />
        <input name="languages" placeholder="Språk" maxLength={300} required aria-label="Språk" />
        <select name="kind" aria-label="Form"><option value="freelance">Frilans (F-skatt)</option><option value="employee">Anställd</option></select>
        <input name="hourly_cost" placeholder="Kostnad/h (kr)" inputMode="decimal" required aria-label="Kostnad per timme" style={{ maxWidth: '7rem' }} />
        <label className="small">F-skatt kontrollerad<input type="date" name="f_tax_checked_on" /></label>
        <button className="secondary">Lägg till tolk</button>
      </form>
      {o.interpreters.length > 0 && <><h2>Nytt uppdrag</h2>
        <form action={jobAction.bind(null, id)} className="card row tk-new">
          <select name="interpreter_id" aria-label="Tolk">{o.interpreters.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</select>
          <input name="client" placeholder="Beställare" maxLength={200} required aria-label="Beställare" />
          <input name="language" placeholder="Språk" maxLength={100} required aria-label="Språk" style={{ maxWidth: '8rem' }} />
          <input type="date" name="job_on" defaultValue={t} aria-label="Datum" />
          <input name="hours" placeholder="Timmar" inputMode="decimal" required aria-label="Timmar" style={{ maxWidth: '5rem' }} />
          <input name="waiting_hours" placeholder="Tidsspillan h" inputMode="decimal" aria-label="Tidsspillan" style={{ maxWidth: '6rem' }} />
          <input name="rate" placeholder="Timpris (kr)" inputMode="decimal" required aria-label="Timpris" style={{ maxWidth: '6rem' }} />
          <input name="travel" placeholder="Resa (kr)" inputMode="decimal" aria-label="Reseersättning" style={{ maxWidth: '6rem' }} />
          <button>Registrera uppdrag</button>
        </form></>}
      <h2>Uppdrag</h2>
      <table className="small"><thead><tr><th>Datum</th><th>Beställare</th><th>Tolk</th><th className="num">Tid</th><th className="num">Pris</th><th className="num">TB</th><th>Faktura</th></tr></thead>
        <tbody>{o.jobs.map((j) => <tr key={j.id} className="tk-job" data-client={j.client} data-overdue={j.overdue ? '1' : '0'}>
          <td>{j.job_on}</td><td>{j.client}<div className="muted">{j.language}</div></td><td>{j.interpreter}</td>
          <td className="num">{h(j.hours)} h{j.waiting_hours ? ` + ${h(j.waiting_hours)} h` : ''}</td><td className="num">{kr(j.price)}</td><td className="num tk-job-tb">{kr(j.tb)} ({h(j.pct)} %)</td>
          <td>{j.invoiced_on ? (j.voucher_id ? <a href={`/c/${id}/verifikationer/${j.voucher_id}`}>{j.invoiced_on}</a> : j.invoiced_on) :
            <form action={invoiceAction.bind(null, id, j.id)}><input type="hidden" name="date" value={t} /><button className="secondary">Fakturera</button></form>}</td></tr>)}
          {!o.jobs.length && <tr><td colSpan={7} className="muted">Inga uppdrag.</td></tr>}</tbody></table>
    </div>
  );
}
