import Link from 'next/link';
import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { GIFT_LABELS, GIFT_LIMITS } from '@/lib/staff-gifts';
import { overview } from '@/lib/services/staff-gifts';
import { benefitAction, giftAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function StaffGifts({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'payroll' });
  const o = await overview(company.id);
  const id = company.id;
  return (
    <div style={{ maxWidth: 1050 }}>
      <h1>Personalgåvor</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Skattefria gränser inklusive moms: julgåva {kr(GIFT_LIMITS.christmas)} kr per år, jubileumsgåva {kr(GIFT_LIMITS.jubilee)} kr när företaget firar 25-, 50-, 75- eller 100-årsjubileum (högst vart 25:e år) och minnesgåva {kr(GIFT_LIMITS.memorial)} kr till den som varit anställd minst sex år – vid jämna födelsedagar från 50 år, efter 20 års anställning eller när anställningen upphör (en gång, utöver vid anställningens slut).
        Går gåvan över gränsen blir hela värdet en skattepliktig förmån. Momsen på personalgåvor får inte dras av, så hela beloppet bokförs som kostnad på konto 7690.</p>
      <div className="row">
        <div className={`card stat ${o.benefitTotal ? 'warn' : ''}`}><div className="label">Förmån i år</div><div className="value sg-benefit">{kr(o.benefitTotal)}</div></div>
        <div className="card stat"><div className="label">Tillfällen för minnesgåva inom 90 dagar</div><div className="value sg-upcoming">{o.upcoming.length}</div></div>
      </div>
      {o.upcoming.length > 0 && <><h2>Kommande tillfällen för minnesgåva</h2><ul className="small">{o.upcoming.map((u) => <li key={`${u.employeeId}${u.date}`} className="sg-jubilee" data-name={u.name}>{u.date} {u.name}: {u.reason}</li>)}</ul></>}
      <h2>Ny gåva</h2>
      <form action={giftAction.bind(null, id)} className="row card">
        <label>Anställd<select name="employee_id" required>{o.employees.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select></label>
        <label>Typ<select name="kind">{Object.entries(GIFT_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <label>Datum<input type="date" name="given_on" defaultValue={today()} required /></label>
        <label>Värde inkl. moms (kr)<input name="amount" inputMode="decimal" required /></label>
        <label>Beskrivning<input name="description" maxLength={300} /></label>
        <label className="row"><input type="checkbox" name="at_termination" /> Minnesgåva när anställningen upphör</label>
        <label className="row"><input type="checkbox" name="book" /> Bokför</label>
        <label>Betalkonto<input name="pay_account" defaultValue="1930" inputMode="numeric" style={{ maxWidth: '6rem' }} /></label>
        <div><button>Registrera gåva</button></div>
      </form>
      <h2>Gåvor</h2>
      <table className="small"><thead><tr><th>Datum</th><th>Anställd</th><th>Typ</th><th className="num">Värde</th><th>Skatt</th><th>Verifikation</th></tr></thead>
        <tbody>{o.rows.map((g) => <tr key={g.id} className="sg-row" data-employee={g.employee} data-kind={g.kind} data-taxable={g.benefit > 0 ? '1' : '0'}>
          <td>{g.given_on}</td><td>{g.employee}</td><td>{GIFT_LABELS[g.kind]}{g.description ? ` – ${g.description}` : ''}</td><td className="num">{kr(g.amount)}</td>
          <td>{g.benefit > 0 ? <><span className="warn">Förmån {kr(g.benefit)} kr: {g.reason}</span>
            {g.onPayroll ? <div className="sg-onpayroll">Lagd på lönen {g.onPayroll}</div> : o.runs.length ? <form action={benefitAction.bind(null, id, g.id)} className="row"><select name="run_id" aria-label="Lönekörning">{o.runs.map((r) => <option key={r.id} value={r.id}>{r.period}</option>)}</select><button className="secondary">Lägg på lönen</button></form> : <div className="muted">Skapa en lönekörning för att lägga förmånen</div>}</> : 'Skattefri'}</td>
          <td>{g.voucher_id ? <Link href={`/c/${id}/verifikationer/${g.voucher_id}`}>Visa</Link> : '–'}</td></tr>)}
          {!o.rows.length && <tr><td colSpan={6} className="muted">Inga gåvor registrerade.</td></tr>}</tbody></table>
    </div>
  );
}
