import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { overview } from '@/lib/services/taxi';
import { commissionAction, reportAction, shiftAction, vehicleAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function Taxi({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const sp = await searchParams;
  const month = typeof sp.month === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(sp.month) ? sp.month : today().slice(0, 7);
  const o = await overview(company.id, month);
  const id = company.id;
  const runSelect = <select name="run_id" aria-label="Lönekörning">{o.runs.map((r) => <option key={r.id} value={r.id}>{r.period}</option>)}</select>;
  return (
    <div style={{ maxWidth: 1150 }}>
      <h1>Taxi</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Varje taxibil ska ha en godkänd taxameter som skickar körpassen till en redovisningscentral. Persontransporter har 6 % moms. Registrera körpassen från taxametern – kontant, kort och fakturerat (t.ex. färdtjänst) – så bokförs de direkt.
        Stäm av mot redovisningscentralens månadsrapport, och se till att inga körpassnummer saknas. Förarnas provision räknas på körintäkten exklusive moms och läggs på lönen.</p>
      <form className="row small" method="get"><input type="month" name="month" defaultValue={month} aria-label="Månad" /><button className="secondary">Visa</button></form>
      {o.attention > 0 && <p className="small bad tx-attention">{o.attention} bilar behöver åtgärdas.</p>}
      <table className="small"><thead><tr><th>Bil</th><th className="num">Körpass</th><th className="num">Kontant</th><th className="num">Kort</th><th className="num">Fakturerat</th><th className="num">Moms 6 %</th><th>Redovisningscentral</th><th>Saknade körpass</th></tr></thead>
        <tbody>{o.vehicles.map((v) => <tr key={v.id} className="tx-vehicle" data-regno={v.regno} data-rec={v.rec.missing ? 'missing' : v.rec.ok ? 'ok' : 'diff'}>
          <td>{v.regno}<div className="muted">{v.taxameter_id}, {v.central}</div></td><td className="num">{v.shifts}</td><td className="num">{kr(v.cash)}</td><td className="num">{kr(v.card)}</td><td className="num">{kr(v.invoiced)}</td>
          <td className="num tx-vat">{kr(v.vat)}</td>
          <td><form action={reportAction.bind(null, id, month, v.id)} className="row">
            <input name="reported_total" inputMode="decimal" defaultValue={v.reported != null ? (v.reported / 100).toFixed(2).replace('.', ',') : ''} aria-label="Rapporterat inkl. moms" style={{ maxWidth: '8rem' }} />
            <button className="secondary">Spara</button></form>
            {v.rec.missing ? (v.shifts ? <span className="muted">Rapport saknas</span> : null) : v.rec.ok ? <span className="good tx-rec">Stämmer</span> : <span className="bad tx-rec">Differens {kr(v.rec.diff ?? 0)} kr</span>}</td>
          <td className="tx-missing">{v.missing.length ? <span className="bad">{v.missing.join(', ')}</span> : <span className="good">Inga</span>}</td></tr>)}
          {!o.vehicles.length && <tr><td colSpan={8} className="muted">Inga bilar.</td></tr>}</tbody></table>
      <form action={vehicleAction.bind(null, id)} className="row">
        <input name="regno" placeholder="Reg.nr" maxLength={10} required aria-label="Registreringsnummer" style={{ maxWidth: '7rem' }} />
        <input name="taxameter_id" placeholder="Taxameterns id" maxLength={50} required aria-label="Taxameter" />
        <input name="central" placeholder="Redovisningscentral" maxLength={100} required aria-label="Redovisningscentral" />
        <label className="small">Provision %<input name="commission_pct" inputMode="decimal" defaultValue="37" style={{ maxWidth: '4rem' }} /></label>
        <button className="secondary">Lägg till bil</button>
      </form>
      <h2>Förare och provision</h2>
      <table className="small"><thead><tr><th>Förare</th><th className="num">Intäkt exkl. moms</th><th className="num">Provision</th><th className="num">På lönen</th><th></th></tr></thead>
        <tbody>{o.drivers.map((d) => <tr key={d.employee_id} className="tx-driver" data-name={d.name}>
          <td>{d.name}</td><td className="num">{kr(d.net)}</td><td className="num tx-commission">{kr(d.commission)}</td><td className="num">{kr(d.paid)}</td>
          <td>{d.toAdd > 0 ? (o.runs.length ? <form action={commissionAction.bind(null, id, month, d.employee_id)} className="row">{runSelect}<button className="secondary">Lägg {kr(d.toAdd)} på lönen</button></form> : <span className="muted">Skapa en lönekörning</span>) : <span className="good">Klar</span>}</td></tr>)}
          {!o.drivers.length && <tr><td colSpan={5} className="muted">Inga körpass med förare denna månad.</td></tr>}</tbody></table>
      <h2>Körpass</h2>
      <table className="small"><thead><tr><th>Datum</th><th>Bil</th><th className="num">Pass</th><th>Förare</th><th className="num">Kontant</th><th className="num">Kort</th><th className="num">Fakturerat</th><th className="num">Km</th></tr></thead>
        <tbody>{o.shifts.map((s) => <tr key={s.id} className="tx-shift" data-pass={s.pass_no}>
          <td>{s.driven_on}</td><td>{o.vehicles.find((v) => v.id === s.vehicle_id)?.regno}</td><td className="num">{s.voucher_id ? <a href={`/c/${id}/verifikationer/${s.voucher_id}`}>{s.pass_no}</a> : s.pass_no}</td><td>{s.driver}</td>
          <td className="num">{kr(s.cash)}</td><td className="num">{kr(s.card)}</td><td className="num">{kr(s.invoiced)}</td><td className="num">{s.km}</td></tr>)}
          {!o.shifts.length && <tr><td colSpan={8} className="muted">Inga körpass denna månad.</td></tr>}</tbody></table>
      {o.vehicles.length > 0 && <form action={shiftAction.bind(null, id)} className="card">
        <div className="row">
          <label>Bil<select name="vehicle_id">{o.vehicles.map((v) => <option key={v.id} value={v.id}>{v.regno}</option>)}</select></label>
          <label>Förare<select name="employee_id"><option value="">–</option>{o.employees.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select></label>
          <label>Körpass nr<input name="pass_no" inputMode="numeric" required style={{ maxWidth: '6rem' }} /></label>
          <label>Datum<input type="date" name="driven_on" defaultValue={today()} required /></label>
        </div>
        <div className="row">
          <label>Kontant (kr)<input name="cash" inputMode="decimal" /></label>
          <label>Kort (kr)<input name="card" inputMode="decimal" /></label>
          <label>Fakturerat (kr)<input name="invoiced" inputMode="decimal" /></label>
          <label>Km<input name="km" inputMode="numeric" style={{ maxWidth: '5rem' }} /></label>
        </div>
        <button>Bokför körpass</button>
      </form>}
    </div>
  );
}
