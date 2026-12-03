import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { isMonth } from '@/lib/services/meal-benefits';
import { overview } from '@/lib/services/parking';
import { assignAction, chargingAction, chargingRunAction, parkingRunAction, spaceAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function Parking({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const sp = await searchParams;
  const { company } = await requireCompany(cid, { perm: 'payroll' });
  const m0 = String(sp.month ?? '');
  const month = isMonth(m0) ? m0 : today().slice(0, 7);
  const o = await overview(company.id, month);
  const id = company.id;
  const [y, mm] = month.split('-').map(Number);
  const shift = (d: number) => { const t = new Date(Date.UTC(y, mm - 1 + d, 1)); return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, '0')}`; };
  const runSelect = <select name="run_id" aria-label="Lönekörning">{o.runs.map((r) => <option key={r.id} value={r.id}>{r.period}</option>)}</select>;
  return (
    <div style={{ maxWidth: 1100 }}>
      <h1>Parkering och laddning {month}</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Fri parkering vid arbetsplatsen är en skattepliktig förmån till marknadsvärdet – utom när den anställdas egen bil behövs i tjänsten (minst 60 dagar eller 300 mil per år).
        Laddning av elbil på arbetsplatsen var skattefri till och med 30 juni 2026; laddning från {o.taxableFrom} är förmån till elens marknadspris.</p>
      <p className="small"><a href={`?month=${shift(-1)}`}>← {shift(-1)}</a> · <a href={`?month=${shift(1)}`}>{shift(1)} →</a></p>
      <div className="row"><div className={`card stat ${o.total ? 'warn' : ''}`}><div className="label">Förmån denna månad</div><div className="value pk-total">{kr(o.total)}</div></div></div>
      <h2>Parkeringsplatser</h2>
      <table className="small"><thead><tr><th>Plats</th><th className="num">Marknadsvärde</th><th>Anställd</th><th className="num">Förmån</th><th>Lön</th></tr></thead>
        <tbody>{o.spaces.map((s) => <tr key={s.id} className="pk-space" data-label={s.label}>
          <td>{s.label}</td><td className="num">{kr(s.market_value)}</td>
          <td><form action={assignAction.bind(null, id, month, s.id)} className="row">
            <select name="employee_id" defaultValue={s.employee_id ?? ''} aria-label="Anställd"><option value="">Ledig</option>{o.employees.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select>
            <label className="row small"><input type="checkbox" name="business_need" defaultChecked={s.business_need} /> Bil i tjänsten</label>
            <input name="own_payment" defaultValue={s.own_payment ? String(s.own_payment / 100) : ''} placeholder="Betalar själv" aria-label="Betalar själv (kr)" style={{ maxWidth: '6rem' }} />
            <button className="secondary">Spara</button></form></td>
          <td className="num pk-benefit">{kr(s.benefit)}</td>
          <td>{s.toAdd > 0 ? (o.runs.length ? <form action={parkingRunAction.bind(null, id, month, s.id)} className="row">{runSelect}<button className="secondary">Lägg {kr(s.toAdd)} på lönen</button></form> : <span className="muted">Skapa en lönekörning</span>)
            : s.onPayroll > 0 ? <span className="pk-onpayroll">Lagd på lönen ({kr(s.onPayroll)})</span> : <span className="muted">–</span>}</td></tr>)}
          {!o.spaces.length && <tr><td colSpan={5} className="muted">Inga platser registrerade.</td></tr>}</tbody></table>
      <form action={spaceAction.bind(null, id, month)} className="row card">
        <label>Plats<input name="label" maxLength={100} required placeholder="T.ex. P12" /></label>
        <label>Marknadsvärde/mån (kr)<input name="market_value" inputMode="decimal" required /></label>
        <div><button>Lägg till plats</button></div>
      </form>
      <h2>Laddning av elbil</h2>
      <table className="small"><thead><tr><th>Anställd</th><th className="num">Laddningar</th><th className="num">kWh (förmån)</th><th className="num">Skattefritt</th><th className="num">Förmån</th><th>Lön</th></tr></thead>
        <tbody>{o.charging.map((c) => <tr key={c.employee_id} className="pk-charging" data-name={c.employee}>
          <td>{c.employee}</td><td className="num">{c.sessions}</td><td className="num">{c.kwh.toLocaleString('sv-SE')}</td><td className="num">{kr(c.taxFree)}</td><td className="num pk-cvalue">{kr(c.value)}</td>
          <td>{c.toAdd > 0 ? (o.runs.length ? <form action={chargingRunAction.bind(null, id, month, c.employee_id)} className="row">{runSelect}<button className="secondary">Lägg {kr(c.toAdd)} på lönen</button></form> : <span className="muted">Skapa en lönekörning</span>)
            : c.onPayroll > 0 ? <span className="pk-onpayroll">Lagd på lönen ({kr(c.onPayroll)})</span> : <span className="muted">{c.value ? '–' : 'Skattefri'}</span>}</td></tr>)}
          {!o.charging.length && <tr><td colSpan={6} className="muted">Inga laddningar denna månad.</td></tr>}</tbody></table>
      <form action={chargingAction.bind(null, id, month)} className="row card">
        <label>Anställd<select name="employee_id" required>{o.employees.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select></label>
        <label>Datum<input type="date" name="charged_on" defaultValue={today()} required /></label>
        <label>Energi (kWh)<input name="kwh" inputMode="decimal" required style={{ maxWidth: '6rem' }} /></label>
        <label>Elpris inkl. moms (kr/kWh)<input name="price_per_kwh" inputMode="decimal" required style={{ maxWidth: '6rem' }} /></label>
        <div><button>Registrera laddning</button></div>
      </form>
    </div>
  );
}
