import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { overview } from '@/lib/services/staff-purchases';
import { purchaseAction, runAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function StaffPurchases({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const sp = await searchParams;
  const { company } = await requireCompany(cid, { perm: 'payroll' });
  const now = new Date().getFullYear();
  const y0 = Number(sp.year);
  const year = Number.isInteger(y0) && y0 >= 2000 && y0 <= now ? y0 : now;
  const o = await overview(company.id, year);
  const id = company.id;
  return (
    <div style={{ maxWidth: 1150 }}>
      <h1>Personalköp {year}</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Personalrabatt på bolagets egna varor och tjänster är skattefri så länge den inte är större än den rabatt kunderna normalt får. Rabatt utöver det är en skattepliktig förmån:
        skillnaden mellan kundpriset och det den anställda betalar. Säljs varan under självkostnad flaggas köpet. Köpet kan dras från nettolönen.</p>
      <p className="small">År: {[now - 1, now].map((y) => <a key={y} href={`?year=${y}`} style={{ marginRight: '.5rem' }}>{y}</a>)}</p>
      <div className="row"><div className={`card stat ${o.benefitTotal ? 'warn' : ''}`}><div className="label">Förmån i år</div><div className="value spu-benefit">{kr(o.benefitTotal)}</div></div></div>
      <table className="small"><thead><tr><th>Datum</th><th>Anställd</th><th>Vara/tjänst</th><th className="num">Kundpris</th><th className="num">Betalt</th><th className="num">Förmån</th><th>Lön</th></tr></thead>
        <tbody>{o.rows.map((p) => <tr key={p.id} className="spu-row" data-employee={p.employee} data-benefit={p.benefit / 100}>
          <td>{p.bought_on}</td><td>{p.employee}</td><td>{p.description}{p.belowCost && <div className="warn spu-belowcost">Under självkostnad ({kr(p.cost_price)} kr)</div>}</td>
          <td className="num">{kr(p.customerPrice)}</td><td className="num">{kr(p.paid_price)}{p.deduct_from_pay && <div className="muted">dras på lönen</div>}</td><td className="num">{kr(p.benefit)}</td>
          <td>{!p.needsPayroll ? <span className="muted">–</span> : p.onPayroll ? <span className="spu-onpayroll">Lagd på lönen {p.onPayroll}</span> : o.runs.length ? <form action={runAction.bind(null, id, p.id)} className="row">
            <select name="run_id" aria-label="Lönekörning">{o.runs.map((r) => <option key={r.id} value={r.id}>{r.period}</option>)}</select><button className="secondary">Lägg på lönen</button></form> : <span className="muted">Skapa en lönekörning</span>}</td></tr>)}
          {!o.rows.length && <tr><td colSpan={7} className="muted">Inga personalköp registrerade.</td></tr>}</tbody></table>
      <h2>Nytt personalköp</h2>
      <form action={purchaseAction.bind(null, id)} className="row card">
        <label>Anställd<select name="employee_id" required>{o.employees.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select></label>
        <label>Datum<input type="date" name="bought_on" defaultValue={today()} required /></label>
        <label>Vara eller tjänst<input name="description" maxLength={300} required /></label>
        <label>Ordinarie pris inkl. moms (kr)<input name="list_price" inputMode="decimal" required /></label>
        <label>Normal kundrabatt (%)<input name="customer_discount" inputMode="decimal" style={{ maxWidth: '5rem' }} /></label>
        <label>Självkostnad (kr)<input name="cost_price" inputMode="decimal" /></label>
        <label>Den anställda betalar (kr)<input name="paid_price" inputMode="decimal" required /></label>
        <label className="row"><input type="checkbox" name="deduct_from_pay" /> Dra på nettolönen</label>
        <label className="row"><input type="checkbox" name="book" /> Bokför försäljningen</label>
        <label>Moms<select name="vat_rate" defaultValue="25"><option value="25">25 %</option><option value="12">12 %</option><option value="6">6 %</option><option value="0">0 %</option></select></label>
        <label>Intäktskonto<input name="sales_account" defaultValue="3001" inputMode="numeric" style={{ maxWidth: '6rem' }} /></label>
        <label>Betalkonto (om inte på lönen)<input name="pay_account" defaultValue="1930" inputMode="numeric" style={{ maxWidth: '6rem' }} /></label>
        <div><button>Registrera köp</button></div>
      </form>
    </div>
  );
}
