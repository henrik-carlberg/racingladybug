import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { overview } from '@/lib/services/profit-sharing';
import { allocateAction, payAction, planAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function ProfitSharing({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'payroll' });
  const o = await overview(company.id);
  const id = company.id;
  const p = o.plan;
  const lastYear = Number(today().slice(0, 4)) - 1;
  return (
    <div style={{ maxWidth: 1000 }}>
      <h1>Vinstandelsstiftelse</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Bolaget avsätter en andel av resultatet till en stiftelse som förvaltar medlen åt de anställda. Avsättningen är avdragsgill och bolaget betalar särskild löneskatt
        ({o.rate.toLocaleString('sv-SE')} %) i stället för arbetsgivaravgifter. Villkoren ska gälla alla anställda och bestämmas i förväg.</p>
      <div className="row"><div className={`card stat ${o.unpaid ? 'warn' : ''}`}><div className="label">Ej inbetalt till stiftelsen</div><div className="value vs-unpaid">{kr(o.unpaid)}</div></div></div>
      <h2>Villkor</h2>
      <form action={planAction.bind(null, id)} className="card">
        <div className="row">
          <label>Stiftelse<input name="foundation_name" maxLength={200} defaultValue={p?.foundation_name ?? ''} required /></label>
          <label>Orgnr<input name="foundation_orgnr" maxLength={20} defaultValue={p?.foundation_orgnr ?? ''} /></label>
          <label>Andel av resultatet (%)<input name="percent" inputMode="decimal" defaultValue={p?.percent ?? ''} required style={{ maxWidth: '6rem' }} /></label>
        </div>
        <div className="row">
          <label>Tröskel (kr)<input name="threshold" inputMode="decimal" defaultValue={p ? String(p.threshold / 100) : '0'} /></label>
          <label>Tak per anställd (kr)<input name="max_per_employee" inputMode="decimal" defaultValue={p?.max_per_employee ? String(p.max_per_employee / 100) : ''} /></label>
          <label>Fördelning<select name="distribution" defaultValue={p?.distribution ?? 'equal'}><option value="equal">Lika per anställd</option><option value="hours">Efter arbetade timmar</option></select></label>
        </div>
        <label>Villkor<textarea name="conditions" maxLength={2000} defaultValue={p?.conditions ?? ''} rows={2} /></label>
        <button>Spara villkor</button>
      </form>
      <h2>Avsättningar</h2>
      <table className="small"><thead><tr><th>År</th><th className="num">Resultat</th><th className="num">Avsättning</th><th className="num">Särskild löneskatt</th><th>Fördelning</th><th>Inbetalning</th></tr></thead>
        <tbody>{o.allocations.map((a) => <tr key={a.id} className="vs-row" data-year={a.year}>
          <td>{a.year}</td><td className="num">{kr(a.profit)}</td><td className="num vs-amount">{kr(a.amount)}</td><td className="num vs-tax">{kr(a.payroll_tax)}</td>
          <td>{a.shares.map((s) => <div key={s.id} className="vs-share" data-name={s.name}>{s.name}: {kr(s.amount)}</div>)}</td>
          <td>{a.paid_on ? <span className="vs-paid">Betald {a.paid_on}</span> : <form action={payAction.bind(null, id, a.id)} className="row"><input type="date" name="paid_on" defaultValue={today()} aria-label="Betaldatum" /><button className="secondary">Betala till stiftelsen</button></form>}</td></tr>)}
          {!o.allocations.length && <tr><td colSpan={6} className="muted">Inga avsättningar gjorda.</td></tr>}</tbody></table>
      {p && <form action={allocateAction.bind(null, id)} className="card">
        <h3>Ny avsättning</h3>
        <div className="row">
          <label>År<input name="year" inputMode="numeric" defaultValue={lastYear} required style={{ maxWidth: '6rem' }} /></label>
          <label>Resultat före avsättning (kr)<input name="profit" inputMode="decimal" required /></label>
          <label>Bokföringsdatum<input type="date" name="date" defaultValue={`${lastYear}-12-31`} required /></label>
        </div>
        {p.distribution === 'hours' && <div className="row">{o.employees.map((e) => <label key={e.id}>{e.name} (timmar)<input name={`hours_${e.id}`} inputMode="numeric" style={{ maxWidth: '6rem' }} /></label>)}</div>}
        <button>Bokför avsättningen</button>
      </form>}
    </div>
  );
}
