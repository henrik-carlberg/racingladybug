import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { isMonth } from '@/lib/services/meal-benefits';
import { overview } from '@/lib/services/health-insurance';
import { endAction, insuranceAction, memberAction, premiumAction, runAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function HealthInsurance({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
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
    <div style={{ maxWidth: 1100 }}>
      <h1>Sjukvårdsförsäkring {month}</h1>
      <Flash searchParams={searchParams} />
      <p className="small">En privat sjukvårdsförsäkring som bolaget betalar är en skattepliktig förmån. Förmånsvärdet är {o.share} % av premien och tas upp på lönen varje månad; byten mitt i månaden räknas per dag. Premien bokförs som kostnad.</p>
      <p className="small"><a href={`?month=${shift(-1)}`}>← {shift(-1)}</a> · <a href={`?month=${shift(1)}`}>{shift(1)} →</a></p>
      {o.insurances.map((i) => <section key={i.id} className="card hi-insurance" data-insurer={i.insurer}>
        <h2 style={{ marginTop: 0 }}>{i.insurer}</h2>
        <p className="small">Årspremie {kr(i.yearly_premium)} kr per anställd · {i.from} – {i.to ?? 'tills vidare'} · Förmån denna månad totalt <strong className="hi-total">{kr(i.monthBenefit)}</strong> kr</p>
        <table className="small"><thead><tr><th>Anställd</th><th>Period</th><th className="num">Förmån</th><th>Lön</th><th></th></tr></thead>
          <tbody>{i.members.map((m) => <tr key={m.id} className="hi-member" data-name={m.name}>
            <td>{m.name}</td><td>{m.joined} – {m.left ?? ''}</td><td className="num hi-benefit">{kr(m.benefit)}</td>
            <td>{m.toAdd > 0 ? (o.runs.length ? <form action={runAction.bind(null, id, month, m.id)} className="row"><select name="run_id" aria-label="Lönekörning">{o.runs.map((r) => <option key={r.id} value={r.id}>{r.period}</option>)}</select><button className="secondary">Lägg {kr(m.toAdd)} på lönen</button></form>
              : <span className="muted">Skapa en lönekörning</span>) : m.onPayroll > 0 ? <span className="hi-onpayroll">Lagd på lönen ({kr(m.onPayroll)})</span> : <span className="muted">–</span>}</td>
            <td>{!m.left && <form action={endAction.bind(null, id, month, m.id)} className="row"><input type="date" name="left_on" aria-label="Avslutas" required /><button className="secondary">Avsluta</button></form>}</td></tr>)}
            {!i.members.length && <tr><td colSpan={5} className="muted">Inga anställda omfattas.</td></tr>}</tbody></table>
        <div className="row">
          <form action={memberAction.bind(null, id, month, i.id)} className="row"><select name="employee_id" aria-label="Anställd">{o.employees.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select>
            <input type="date" name="joined_on" defaultValue={i.from} aria-label="Från" required /><button className="secondary">Lägg till anställd</button></form>
          <form action={premiumAction.bind(null, id, month, i.id)} className="row"><input name="amount" inputMode="decimal" placeholder="Premie (kr)" aria-label="Premie" required style={{ maxWidth: '7rem' }} />
            <input type="date" name="paid_on" defaultValue={today()} aria-label="Betald" /><input name="pay_account" defaultValue="1930" aria-label="Betalkonto" style={{ maxWidth: '5rem' }} /><button className="secondary">Bokför premie</button></form>
        </div>
      </section>)}
      {!o.insurances.length && <p className="muted">Ingen försäkring registrerad.</p>}
      <h2>Ny försäkring</h2>
      <form action={insuranceAction.bind(null, id, month)} className="row card">
        <label>Försäkringsbolag<input name="insurer" maxLength={200} required /></label>
        <label>Årspremie per anställd (kr)<input name="yearly_premium" inputMode="decimal" required /></label>
        <label>Från<input type="date" name="valid_from" required /></label>
        <label>Till<input type="date" name="valid_to" /></label>
        <div><button>Registrera försäkring</button></div>
      </form>
    </div>
  );
}
