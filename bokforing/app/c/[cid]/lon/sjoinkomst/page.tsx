import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { AREA_LABELS, FLAG_LABELS, OCEAN_DAYS } from '@/lib/seafarers';
import { overview } from '@/lib/services/seafarers';
import { appliedAction, paidAction, periodAction, supportAction, vesselAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function Seafarers({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'payroll' });
  const sp = await searchParams;
  const month = typeof sp.month === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(sp.month) ? sp.month : today().slice(0, 7);
  const o = await overview(company.id, month);
  const id = company.id;
  return (
    <div style={{ maxWidth: 1150 }}>
      <h1>Sjöinkomst och sjöfartsstöd</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Lön för arbete ombord på ett svenskt eller annat EES-handelsfartyg är sjöinkomst. Sjömannen får sjöinkomstavdrag med 35 000 kr (närfart) eller 36 000 kr (fjärrfart) för helt år, räknat per dag med sjöinkomst,
        och skatt dras enligt skattetabellerna för sjömän. I arbetsgivardeklarationen anges fartygets signal, fartområde och antal dagar med sjöinkomst. Arbetar sjömannen på ett utländskt fartyg i oceanfart kan lönen vara skattefri
        om vistelsen utomlands är minst {OCEAN_DAYS} dagar under en tolvmånadersperiod. Rederier kan få sjöfartsstöd från Trafikverket som motsvarar skatteavdrag och arbetsgivaravgifter för sjöinkomsten.</p>
      <form className="row small" method="get"><input type="month" name="month" defaultValue={month} aria-label="Månad" /><button className="secondary">Visa</button></form>
      <h2>Sjömän {month.slice(0, 4)}</h2>
      <table className="small"><thead><tr><th>Sjöman</th><th className="num">Dagar närfart</th><th className="num">Dagar fjärrfart</th><th className="num">Sjöinkomstavdrag</th><th>Arbetsgivardeklaration {month}</th><th>Oceanfart</th></tr></thead>
        <tbody>{o.seafarers.map((s) => <tr key={s.employee_id} className="sf-row" data-name={s.name}>
          <td>{s.name}</td><td className="num">{s.near}</td><td className="num">{s.far}</td><td className="num sf-deduction">{kr(s.deduction)}</td>
          <td className="sf-month">{s.month.near ? `Närfart ${s.month.near} dagar` : ''}{s.month.near && s.month.far ? ', ' : ''}{s.month.far ? `Fjärrfart ${s.month.far} dagar` : ''}{!s.month.near && !s.month.far ? '–' : ''}</td>
          <td className="sf-ocean">{s.ocean === 'tax_free' ? <span className="good">{s.oceanDays} dagar – skattefri</span> : s.ocean === 'not_yet' ? <span className="muted">{s.oceanDays} av {OCEAN_DAYS} dagar</span> : ''}</td></tr>)}
          {!o.seafarers.length && <tr><td colSpan={6} className="muted">Inga perioder ombord.</td></tr>}</tbody></table>
      {o.vessels.length > 0 && o.employees.length > 0 && <form action={periodAction.bind(null, id)} className="row">
        <select name="employee_id" aria-label="Sjöman">{o.employees.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select>
        <select name="vessel_id" aria-label="Fartyg">{o.vessels.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}</select>
        <label className="small">Från<input type="date" name="from_on" required /></label>
        <label className="small">Till<input type="date" name="to_on" required /></label>
        <button className="secondary">Lägg till period ombord</button>
      </form>}
      <h2>Fartyg och sjöfartsstöd</h2>
      <table className="small"><thead><tr><th>Fartyg</th><th>Flagg</th><th>Fartområde</th><th>Sjöfartsstöd</th></tr></thead>
        <tbody>{o.vessels.map((v) => <tr key={v.id} className="sf-vessel" data-name={v.name}>
          <td>{v.name}{v.call_sign ? <div className="muted">{v.call_sign}</div> : null}</td><td>{FLAG_LABELS[v.flag]}{v.ocean ? ', oceanfart' : ''}</td><td>{AREA_LABELS[v.area]}</td>
          <td>{v.flag !== 'other' ? <form action={supportAction.bind(null, id, v.id)} className="row">
            <input type="month" name="period" defaultValue={month} aria-label="Månad" />
            <input name="tax" inputMode="decimal" placeholder="Skatteavdrag" aria-label="Skatteavdrag" style={{ maxWidth: '8rem' }} />
            <input name="fees" inputMode="decimal" placeholder="Arbetsgivaravgifter" aria-label="Arbetsgivaravgifter" style={{ maxWidth: '8rem' }} />
            <button className="secondary">Spara stöd</button></form> : <span className="muted">Inget stöd för fartyg utanför EES</span>}</td></tr>)}
          {!o.vessels.length && <tr><td colSpan={4} className="muted">Inga fartyg.</td></tr>}</tbody></table>
      <form action={vesselAction.bind(null, id)} className="row">
        <input name="name" placeholder="Fartyg" maxLength={100} required aria-label="Fartyg" />
        <input name="call_sign" placeholder="Signal" maxLength={20} aria-label="Signal" style={{ maxWidth: '6rem' }} />
        <select name="flag" aria-label="Flagg"><option value="SE">Svenskt</option><option value="EES">Annat EES-land</option><option value="other">Utanför EES</option></select>
        <select name="area" aria-label="Fartområde"><option value="near">Närfart</option><option value="far">Fjärrfart</option></select>
        <label className="row small"><input type="checkbox" name="ocean" /> Oceanfart</label>
        <button className="secondary">Lägg till fartyg</button>
      </form>
      {o.support.length > 0 && <table className="small"><thead><tr><th>Månad</th><th>Fartyg</th><th className="num">Skatteavdrag</th><th className="num">Avgifter</th><th className="num">Stöd</th><th>Status</th></tr></thead>
        <tbody>{o.support.map((s) => <tr key={`${s.vessel_id}-${s.period}`} className="sf-support" data-period={s.period} data-vessel={s.vessel}>
          <td>{s.period}</td><td>{s.vessel}</td><td className="num">{kr(s.tax)}</td><td className="num">{kr(s.fees)}</td><td className="num sf-amount">{kr(s.amount)}</td>
          <td>{s.paid_on ? <span className="good sf-paid">Utbetalt {s.paid_on}</span> : s.applied_on ? <form action={paidAction.bind(null, id, s.vessel_id, s.period)} className="row"><span className="small">Sökt {s.applied_on}</span>
            <input type="date" name="paid_on" defaultValue={today()} aria-label="Utbetalt" /><input name="bank_account" defaultValue="1930" inputMode="numeric" aria-label="Bankkonto" style={{ maxWidth: '5rem' }} /><button className="secondary">Utbetalt</button></form>
            : <form action={appliedAction.bind(null, id, s.vessel_id, s.period)} className="row"><input type="date" name="applied_on" defaultValue={today()} aria-label="Sökt" /><button className="secondary">Sökt hos Trafikverket</button></form>}</td></tr>)}</tbody></table>}
    </div>
  );
}
