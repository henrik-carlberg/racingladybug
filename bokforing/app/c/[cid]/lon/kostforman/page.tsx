import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { isMonth, overview } from '@/lib/services/meal-benefits';
import { housingAction, mealAction, runAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function MealBenefits({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const sp = await searchParams;
  const { company } = await requireCompany(cid, { perm: 'payroll' });
  const m0 = String(sp.month ?? '');
  const month = isMonth(m0) ? m0 : today().slice(0, 7);
  const o = await overview(company.id, month);
  const id = company.id;
  const [y, mm] = month.split('-').map(Number);
  const shift = (d: number) => { const t = new Date(Date.UTC(y, mm - 1 + d, 1)); return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, '0')}`; };
  return (
    <div style={{ maxWidth: 1150 }}>
      <h1>Kost- och bostadsförmån {month}</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Fria måltider värderas med Skatteverkets schablon {y}: helt fri kost {kr(o.rates.full)} kr, lunch eller middag {kr(o.rates.lunch)} kr och frukost {kr(o.rates.breakfast)} kr per dag. Det den anställda betalar själv minskar värdet.
        Mat vid intern representation (t.ex. personalfest eller intern kurs) är skattefri och registreras inte här – arbetsluncher är däremot förmån. Bostad värderas till marknadshyran minus den hyra den anställda betalar.</p>
      <p className="small"><a href={`?month=${shift(-1)}`}>← {shift(-1)}</a> · <a href={`?month=${shift(1)}`}>{shift(1)} →</a></p>
      <table className="small"><thead><tr><th>Anställd</th><th>Måltider</th><th className="num">Kost</th><th className="num">Bostad</th><th>Lön</th></tr></thead>
        <tbody>{o.rows.map((r) => <tr key={r.id} className="mb-row" data-name={r.name}>
          <td>{r.name}</td>
          <td><form action={mealAction.bind(null, id, month, r.id)} className="row">
            <input name="full_days" defaultValue={r.meals?.full_days || ''} aria-label="Helt fri kost (dagar)" placeholder="Hela dagar" inputMode="numeric" style={{ maxWidth: '5.5rem' }} />
            <input name="lunches" defaultValue={r.meals?.lunches || ''} aria-label="Luncher eller middagar" placeholder="Luncher" inputMode="numeric" style={{ maxWidth: '5rem' }} />
            <input name="breakfasts" defaultValue={r.meals?.breakfasts || ''} aria-label="Frukostar" placeholder="Frukostar" inputMode="numeric" style={{ maxWidth: '5.5rem' }} />
            <input name="own_payment" defaultValue={r.meals?.own_payment ? String(r.meals.own_payment / 100) : ''} aria-label="Egen betalning (kr)" placeholder="Betalt själv" inputMode="decimal" style={{ maxWidth: '6rem' }} />
            <button className="secondary">Spara</button></form></td>
          <td className="num mb-meal">{kr(r.meal.value)}</td>
          <td className="num mb-housing">{kr(r.housingValue)}</td>
          <td>{r.toAdd > 0 ? (o.runs.length ? <form action={runAction.bind(null, id, month, r.id)} className="row">
            <select name="run_id" aria-label="Lönekörning">{o.runs.map((x) => <option key={x.id} value={x.id}>{x.period}</option>)}</select><button className="secondary">Lägg {kr(r.toAdd)} på lönen</button></form>
            : <span className="muted">Skapa en lönekörning</span>) : r.onPayroll > 0 ? <span className="mb-onpayroll">Lagd på lönen ({kr(r.onPayroll)})</span> : <span className="muted">–</span>}</td></tr>)}
          {!o.rows.length && <tr><td colSpan={5} className="muted">Inga anställda.</td></tr>}</tbody></table>
      <h2>Bostäder</h2>
      {o.housing.length > 0 && <ul className="small">{o.housing.map((h) => <li key={h.id} className="mb-home">{h.employee}: {h.description} – marknadshyra {kr(h.monthly_value)} kr/mån{h.own_payment ? `, betalar ${kr(h.own_payment)} kr` : ''} ({h.from} – {h.to ?? 'tills vidare'})</li>)}</ul>}
      <form action={housingAction.bind(null, id, month)} className="row card">
        <label>Anställd<select name="employee_id" required>{o.rows.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></label>
        <label>Bostad<input name="description" maxLength={200} required placeholder="T.ex. Lägenhet Storgatan 1" /></label>
        <label>Marknadshyra/mån (kr)<input name="monthly_value" inputMode="decimal" required /></label>
        <label>Den anställda betalar/mån (kr)<input name="own_payment" inputMode="decimal" /></label>
        <label>Från<input type="date" name="valid_from" defaultValue={`${month}-01`} required /></label>
        <label>Till<input type="date" name="valid_to" /></label>
        <div><button>Registrera bostad</button></div>
      </form>
    </div>
  );
}
