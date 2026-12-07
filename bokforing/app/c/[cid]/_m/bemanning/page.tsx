import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { overview } from '@/lib/services/staffing';
import { assignmentAction, hoursAction, invoiceAction } from './actions';

export const dynamic = 'force-dynamic';
const pct = (n: number) => `${String(n).replace('.', ',')} %`;

export default async function Staffing({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const sp = await searchParams;
  const month = typeof sp.month === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(sp.month) ? sp.month : today().slice(0, 7);
  const o = await overview(company.id, month);
  const id = company.id;
  return (
    <div style={{ maxWidth: 1150 }}>
      <h1>Personaluthyrning</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Följ upp varje konsultuppdrag med timpris mot kund och lönekostnad per timme. Täckningsbidraget visar vad uppdraget lämnar efter lönekostnaden, och beläggningen hur stor del av månadens arbetstid som fakturerats.
        Hyrs personal ut till ett byggföretag för byggtjänster gäller omvänd skattskyldighet – fakturan saknar moms och försäljningen redovisas i ruta 41.</p>
      <form className="row small" method="get"><input type="month" name="month" defaultValue={month} aria-label="Månad" /><button className="secondary">Visa</button></form>
      <div className="row small">
        <span>Intäkt <b className="sb-revenue">{kr(o.total.revenue)}</b> kr</span><span>Lönekostnad <b>{kr(o.total.cost)}</b> kr</span><span>Täckningsbidrag <b className="sb-contribution">{kr(o.total.contribution)}</b> kr</span>
        <span>Arbetstid i månaden {o.available} timmar</span>
      </div>
      <table className="small"><thead><tr><th>Konsult</th><th>Kund</th><th className="num">Timpris</th><th className="num">Kostnad/tim</th><th className="num">Timmar {month}</th><th className="num">Täckningsbidrag</th><th></th></tr></thead>
        <tbody>{o.assignments.map((a) => <tr key={a.id} className="sb-row" data-employee={a.employee} data-customer={a.customer}>
          <td>{a.employee}</td><td>{a.customer}{a.construction ? <div className="muted">Bygg – omvänd moms</div> : null}</td><td className="num">{kr(a.hourly_rate)}</td><td className="num">{kr(a.hourly_cost)}</td>
          <td className="num">{a.hours ? a.hours.hours : '–'}</td><td className="num sb-margin">{a.hours ? `${kr(a.contribution)} (${pct(a.pct)})` : '–'}</td>
          <td>{a.active && !a.hours?.invoiced_on ? <form action={hoursAction.bind(null, id, a.id)} className="row"><input type="hidden" name="period" value={month} />
            <input name="hours" inputMode="decimal" defaultValue={a.hours?.hours ?? ''} aria-label="Timmar" style={{ maxWidth: '5rem' }} /><button className="secondary">Rapportera</button></form>
            : a.hours?.invoiced_on ? <span className="good">Fakturerad {a.hours.invoiced_on}</span> : <span className="muted">Pågår inte</span>}</td></tr>)}
          {!o.assignments.length && <tr><td colSpan={7} className="muted">Inga uppdrag.</td></tr>}</tbody></table>
      {o.utilization.length > 0 && <><h2>Beläggning {month}</h2>
        <table className="small"><thead><tr><th>Konsult</th><th className="num">Timmar</th><th className="num">Beläggning</th></tr></thead>
          <tbody>{o.utilization.map((u) => <tr key={u.employee_id} className="sb-util" data-name={u.name}><td>{u.name}</td><td className="num">{u.hours}</td><td className="num sb-pct">{pct(u.pct)}</td></tr>)}</tbody></table></>}
      {o.uninvoiced.length > 0 && <><h2>Att fakturera</h2>
        <table className="small"><thead><tr><th>Månad</th><th>Konsult</th><th>Kund</th><th className="num">Timmar</th><th></th></tr></thead>
          <tbody>{o.uninvoiced.map((h) => <tr key={h.id} className="sb-invoice" data-employee={h.employee} data-period={h.period}>
            <td className={h.late ? 'bad' : ''}>{h.period}</td><td>{h.employee}</td><td>{h.customer}</td><td className="num">{h.hours}</td>
            <td><form action={invoiceAction.bind(null, id, h.id)} className="row"><input type="date" name="date" defaultValue={today()} aria-label="Fakturadatum" /><button className="secondary">Fakturera</button></form></td></tr>)}</tbody></table></>}
      <h2>Nytt uppdrag</h2>
      {o.employees.length && o.customers.length ? <form action={assignmentAction.bind(null, id)} className="card row">
        <select name="employee_id" aria-label="Konsult">{o.employees.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select>
        <select name="customer_id" aria-label="Kund">{o.customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
        <label className="small">Timpris (kr)<input name="hourly_rate" inputMode="decimal" required style={{ maxWidth: '6rem' }} /></label>
        <label className="small">Lönekostnad/tim (kr)<input name="hourly_cost" inputMode="decimal" required style={{ maxWidth: '6rem' }} /></label>
        <label className="small">Från<input type="date" name="start_on" defaultValue={`${month}-01`} required /></label>
        <label className="small">Till<input type="date" name="end_on" /></label>
        <label className="row small"><input type="checkbox" name="construction" /> Kunden är byggföretag (omvänd moms)</label>
        <button>Lägg till uppdrag</button>
      </form> : <p className="muted small">Lägg först upp anställda och kunder.</p>}
    </div>
  );
}
