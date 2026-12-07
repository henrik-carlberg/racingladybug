import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { ACTIVITY_LABELS, EXEMPT_SALES } from '@/lib/platform-reporting';
import { overview } from '@/lib/services/platform-reporting';
import { filedAction, rateAction, saleAction, sellerAction, updateSellerAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function PlatformReporting({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const sp = await searchParams;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const y0 = Number(sp.year), def = Number(today().slice(0, 4)) - 1;
  const year = Number.isInteger(y0) && y0 >= 2023 && y0 <= 2100 ? y0 : def;
  const o = await overview(company.id, year);
  const id = company.id;
  const eur = (c: number) => (c / 100).toLocaleString('sv-SE', { maximumFractionDigits: 0 });
  return (
    <div style={{ maxWidth: 1200 }}>
      <h1>Plattformsrapportering (DAC7) {year}</h1>
      <Flash searchParams={searchParams} />
      <p className="small"><a href={`?year=${year - 1}`}>← {year - 1}</a> · <a href={`?year=${year + 1}`}>{year + 1} →</a></p>
      <p className="small">För dig som driver en digital plattform där andra säljer varor, tjänster eller hyr ut bostäder och transportmedel. Uppgifter om säljarna och ersättningen per kvartal
        lämnas till Skatteverket senast {o.deadline}. Säljare som bara säljer varor och har färre än {EXEMPT_SALES} försäljningar och högst 2 000 euro under året behöver inte rapporteras.</p>
      <div className="row">
        <div className="card stat"><div className="label">Ska rapporteras</div><div className="value dac-reportable">{o.reportable}</div></div>
        <div className="card stat"><div className="label">Undantagna</div><div className="value dac-exempt">{o.exempt}</div></div>
        <div className={`card stat ${o.incomplete ? 'bad' : ''}`}><div className="label">Saknar uppgifter</div><div className="value dac-incomplete">{o.incomplete}</div></div>
        <div className={`card stat ${o.report ? 'good' : ''}`}><div className="label">Rapport</div><div className="value dac-status">{o.report ? `Lämnad ${o.report.filed_on}` : `Senast ${o.deadline}`}</div></div>
      </div>
      <form action={rateAction.bind(null, id, year)} className="row small"><label>Eurokurs (kr/EUR)<input name="eur_rate" inputMode="decimal" defaultValue={String(o.eurRate)} style={{ maxWidth: '6rem' }} /></label><button className="secondary">Spara</button></form>
      <h2>Säljare</h2>
      <table className="small"><thead><tr><th>Säljare</th><th>Verksamhet</th>{[1, 2, 3, 4].map((q) => <th key={q} className="num">Kv {q}</th>)}<th className="num">Summa</th><th className="num">Antal</th><th>Status</th></tr></thead>
        <tbody>{o.sellers.map((s) => <tr key={s.id} className="dac-seller" data-name={s.name} data-exempt={s.exempt ? '1' : '0'}>
          <td><details><summary>{s.name}</summary>
            <form action={updateSellerAction.bind(null, id, year, s.id)} className="card">
              <label>Namn<input name="name" defaultValue={s.name} required maxLength={200} /></label>
              <label className="row small"><input type="checkbox" name="entity" defaultChecked={s.entity} /> Företag</label>
              <label>Person-/orgnr eller TIN<input name="tin" defaultValue={s.tin} maxLength={40} /></label>
              <label>Momsnr<input name="vat_no" defaultValue={s.vat_no} maxLength={40} /></label>
              <label>Födelsedatum<input type="date" name="birth_date" defaultValue={s.birth_date ?? ''} /></label>
              <label>Adress<input name="address" defaultValue={s.address} maxLength={300} /></label>
              <label>Land<input name="country" defaultValue={s.country} maxLength={2} style={{ maxWidth: '4rem' }} /></label>
              <label>Bankkonto (IBAN)<input name="iban" defaultValue={s.iban} maxLength={40} /></label>
              <button className="secondary">Spara</button></form></details></td>
          <td>{s.activities.join(', ') || '–'}</td>
          {s.quarters.map((q) => <td key={q.quarter} className="num">{q.consideration ? kr(q.consideration) : '–'}</td>)}
          <td className="num dac-total">{kr(s.total)}<div className="muted">≈ {eur(s.eurCents)} EUR</div></td><td className="num">{s.count}</td>
          <td>{!s.hasSales ? <span className="muted">Ingen försäljning</span> : s.exempt ? <span className="dac-state">Undantagen</span>
            : s.missing.length ? <span className="bad dac-state">Saknar: {s.missing.join(', ')}</span> : <span className="good dac-state">Klar</span>}</td></tr>)}
          {!o.sellers.length && <tr><td colSpan={9} className="muted">Inga säljare registrerade.</td></tr>}</tbody></table>
      {!o.report && <>
        <h3>Ersättning per kvartal</h3>
        {o.sellers.length ? <form action={saleAction.bind(null, id, year)} className="row card">
          <label>Säljare<select name="seller_id">{o.sellers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
          <label>Kvartal<select name="quarter">{[1, 2, 3, 4].map((q) => <option key={q} value={q}>{q}</option>)}</select></label>
          <label>Verksamhet<select name="activity">{Object.entries(ACTIVITY_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          <label>Ersättning (kr)<input name="consideration" inputMode="decimal" required style={{ maxWidth: '8rem' }} /></label>
          <label>Avgifter (kr)<input name="fees" inputMode="decimal" style={{ maxWidth: '7rem' }} /></label>
          <label>Antal<input name="activities" inputMode="numeric" required style={{ maxWidth: '5rem' }} /></label>
          <div><button>Spara</button></div></form> : null}
        <h3>Ny säljare</h3>
        <form action={sellerAction.bind(null, id, year)} className="row card">
          <label>Namn<input name="name" required maxLength={200} /></label>
          <label className="row small"><input type="checkbox" name="entity" /> Företag</label>
          <label>Person-/orgnr eller TIN<input name="tin" maxLength={40} /></label>
          <label>Momsnr<input name="vat_no" maxLength={40} /></label>
          <label>Födelsedatum<input type="date" name="birth_date" /></label>
          <label>Adress<input name="address" maxLength={300} /></label>
          <label>Land<input name="country" defaultValue="SE" maxLength={2} style={{ maxWidth: '4rem' }} /></label>
          <label>Bankkonto (IBAN)<input name="iban" maxLength={40} /></label>
          <div><button>Lägg till säljare</button></div></form>
        <h3>Lämna rapporten</h3>
        <form action={filedAction.bind(null, id, year)} className="row card">
          <label>Lämnad<input type="date" name="filed_on" defaultValue={today()} required /></label>
          <label>Referens<input name="reference" maxLength={100} /></label>
          <div><button>Markera som lämnad</button></div></form></>}
    </div>
  );
}
