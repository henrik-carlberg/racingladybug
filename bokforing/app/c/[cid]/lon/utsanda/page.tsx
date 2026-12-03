import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { today } from '@/lib/format';
import { overview } from '@/lib/services/posted-workers';
import { addAction, updateAction } from './actions';

export const dynamic = 'force-dynamic';

const A1: Record<string, { text: string; cls: string }> = {
  ok: { text: 'A1 giltigt', cls: 'good' }, missing: { text: 'A1 saknas', cls: 'bad' }, expired: { text: 'A1 har gått ut', cls: 'bad' },
  expires_soon: { text: 'A1 går ut före utsändningens slut', cls: 'warn' }, not_needed: { text: '–', cls: 'muted' },
};
const SOCIAL: Record<string, string> = { SE: 'Sverige', abroad: 'Arbetslandet', check: 'Kontrollera' };

type R = Awaited<ReturnType<typeof overview>>['rows'][number] | null;
const Fields = ({ r }: { r: R }) => <>
  <div className="row">
    <label>Typ<select name="kind" defaultValue={r?.kind ?? 'posted'}><option value="posted">Utsänd från Sverige</option><option value="cross_border">Gränsgångare / flera länder</option></select></label>
    <label>Land<input name="country" maxLength={2} defaultValue={r?.country ?? ''} required placeholder="DE" style={{ maxWidth: '4rem' }} /></label>
    <label>Från<input type="date" name="start_on" defaultValue={r?.start_on ?? today()} required /></label>
    <label>Till<input type="date" name="end_on" defaultValue={r?.end_on ?? ''} required /></label>
  </div>
  <div className="row">
    <label>Dagar i arbetslandet (12 mån)<input name="days_abroad" inputMode="numeric" defaultValue={r?.days_abroad ?? 0} style={{ maxWidth: '5rem' }} /></label>
    <label>Dagar i Sverige under perioden<input name="days_in_sweden" inputMode="numeric" defaultValue={r?.days_in_sweden ?? 0} style={{ maxWidth: '5rem' }} /></label>
    <label className="row small"><input type="checkbox" name="taxed_abroad" defaultChecked={r?.taxed_abroad} /> Beskattas i arbetslandet</label>
    <label className="row small"><input type="checkbox" name="foreign_employer_pe" defaultChecked={r?.foreign_employer_pe} /> Lönen belastar fast driftställe där</label>
  </div>
  <div className="row">
    <label>A1 från<input type="date" name="a1_from" defaultValue={r?.a1_from ?? ''} /></label>
    <label>A1 till<input type="date" name="a1_to" defaultValue={r?.a1_to ?? ''} /></label>
    <label>Referens<input name="a1_reference" maxLength={100} defaultValue={r?.a1_reference ?? ''} /></label>
    <label>Anteckning<input name="note" maxLength={1000} defaultValue={r?.note ?? ''} /></label>
  </div></>;

export default async function Posted({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'payroll' });
  const o = await overview(company.id);
  const id = company.id;
  return (
    <div style={{ maxWidth: 1200 }}>
      <h1>Utsända och gränsgångare</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Inom EU/EES, Schweiz och Storbritannien får en utsänd behålla svensk socialförsäkring i högst 24 månader med intyg A1 från Försäkringskassan (blankett 6220 och arbetsgivarens 6221).
        Lönen är skattefri i Sverige enligt ettårsregeln (minst ett år i samma land) eller sexmånadersregeln (minst sex månader och beskattad i arbetslandet) – med högst sex dagar i Sverige per hel månad eller 72 dagar per år.
        Annars gäller skatteavtalets 183-dagarsregel.</p>
      <div className="row"><div className={`card stat ${o.attention ? 'bad' : ''}`}><div className="label">A1 att åtgärda</div><div className="value pw-attention">{o.attention}</div></div></div>
      <table className="small"><thead><tr><th>Anställd</th><th>Land och period</th><th>Socialavgifter</th><th>Skatt</th><th>A1</th></tr></thead>
        <tbody>{o.rows.map((r) => <tr key={r.id} className="pw-row" data-name={r.employee} data-a1={r.a1} data-rule={r.tax.rule} data-social={r.social.country}>
          <td><details><summary>{r.employee}</summary><form action={updateAction.bind(null, id, r.id)} className="card"><Fields r={r} /><button className="secondary">Spara</button></form></details></td>
          <td>{r.country} · {r.start_on} – {r.end_on}<div className="muted">{r.months} hela månader</div></td>
          <td><strong>{SOCIAL[r.social.country]}</strong><div className="muted">{r.social.reason}</div></td>
          <td><strong>{r.tax.taxFreeInSweden ? 'Skattefri i Sverige' : 'Skatt i Sverige'}</strong><div className="muted">{r.tax.reason}</div></td>
          <td><span className={`pw-a1 ${A1[r.a1].cls}`}>{A1[r.a1].text}</span>{r.a1_to ? <div className="muted">{r.a1_from} – {r.a1_to}</div> : null}</td></tr>)}
          {!o.rows.length && <tr><td colSpan={5} className="muted">Inga utsändningar registrerade.</td></tr>}</tbody></table>
      <h2>Registrera arbete utomlands</h2>
      {o.employees.length ? <form action={addAction.bind(null, id)} className="card">
        <label>Anställd<select name="employee_id" required>{o.employees.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select></label>
        <Fields r={null} /><button>Registrera</button></form> : <p className="muted">Lägg upp anställda först.</p>}
    </div>
  );
}
