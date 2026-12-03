import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { BONUS_SOURCES, KIND_LABELS, PURPOSE_LABELS } from '@/lib/capital-change';
import { overview } from '@/lib/services/capital-change';
import { decideAction, registerAction, stepsAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function CapitalChange({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { owner: true, perm: 'ledger' });
  const o = await overview(company.id);
  const id = company.id;
  const s = o.register.settings;
  return (
    <div style={{ maxWidth: 1100 }}>
      <h1>Ändring av aktiekapital</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Fondemission (överföring från fritt eget kapital eller uppskrivningsfond), minskning av aktiekapitalet och apportemission (aktier mot annan egendom än pengar).
        Stämman beslutar, ändringen anmäls till Bolagsverket och bokförs först när den är registrerad. Aktiekapitalet får aldrig bli lägre än 25 000 kr.</p>
      {!s ? <p className="card">Lägg upp <a href={`/c/${id}/aktiebok`}>aktieboken</a> först.</p> : <>
        <div className="row">
          <div className="card stat"><div className="label">Aktiekapital</div><div className="value cc-capital">{kr(s.share_capital)}</div></div>
          <div className="card stat"><div className="label">Antal aktier</div><div className="value cc-shares">{s.total_shares}</div></div>
          <div className="card stat"><div className="label">Kvotvärde</div><div className="value">{kr(o.register.quota)}</div></div>
          <div className="card stat"><div className="label">Fritt eget kapital</div><div className="value cc-free">{kr(o.free)}</div></div>
        </div>
        <h2>Beslut</h2>
        <table className="small"><thead><tr><th>Beslutat</th><th>Typ</th><th className="num">Belopp</th><th className="num">Nya aktier</th><th>Bokföring</th><th>Checklista</th></tr></thead>
          <tbody>{o.rows.map((r) => <tr key={r.id} className="cc-row" data-kind={r.kind} data-status={r.status}>
            <td>{r.decided_on}</td>
            <td>{r.label}{r.purposeLabel ? <div className="muted">{r.purposeLabel}</div> : null}{r.kind === 'in_kind' ? <div className="muted">{r.holder_name}: {r.asset_text} ({kr(r.asset_value)})</div> : null}</td>
            <td className="num">{kr(r.amount)}</td><td className="num">{r.new_shares || '–'}</td>
            <td>{r.lines.map((l) => <div key={l.account}>{l.amount > 0 ? 'D' : 'K'} {l.account} {kr(Math.abs(l.amount))}</div>)}</td>
            <td>{r.status === 'registered' ? <span className="cc-done">Registrerad {r.registered_on}{r.voucher_id ? <> · <a href={`/c/${id}/verifikationer/${r.voucher_id}`}>verifikation</a></> : null}</span> : <>
              <form action={stepsAction.bind(null, id, r.id)} className="row">
                <label className="row small"><input type="checkbox" name="minutes_done" defaultChecked={r.minutes_done} /> Protokoll klart</label>
                <label className="small">Anmält<input type="date" name="filed_on" defaultValue={r.filed_on ?? ''} /></label>
                <button className="secondary">Spara</button></form>
              {r.minutes_done && r.filed_on && <form action={registerAction.bind(null, id, r.id)} className="row">
                <label className="small">Registrerat<input type="date" name="registered_on" defaultValue={today()} required /></label>
                <button>Bokför registreringen</button></form>}</>}</td></tr>)}
            {!o.rows.length && <tr><td colSpan={6} className="muted">Inga beslut registrerade.</td></tr>}</tbody></table>
        <h2>Nytt beslut</h2>
        <form action={decideAction.bind(null, id)} className="card">
          <div className="row">
            <label>Typ<select name="kind">{Object.entries(KIND_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
            <label>Beslutsdatum<input type="date" name="decided_on" defaultValue={today()} required /></label>
            <label>Belopp (kr)<input name="amount" inputMode="decimal" required /></label>
            <label>Nya aktier<input name="new_shares" inputMode="numeric" placeholder="0" style={{ maxWidth: '6rem' }} /></label>
            <label>Aktieslag<select name="share_class" defaultValue="B"><option value="A">A</option><option value="B">B</option></select></label>
          </div>
          <fieldset className="row"><legend className="small">Fondemission</legend>
            <label>Från<select name="source_account">{Object.entries(BONUS_SOURCES).map(([k, v]) => <option key={k} value={k}>{k} {v}</option>)}</select></label></fieldset>
          <fieldset className="row"><legend className="small">Minskning</legend>
            <label>Ändamål<select name="purpose">{Object.entries(PURPOSE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label></fieldset>
          <fieldset className="row"><legend className="small">Apportemission</legend>
            <label>Tecknare<input name="holder_name" maxLength={200} /></label>
            <label>Person-/orgnr<input name="holder_id" maxLength={20} /></label>
            <label>Egendom<input name="asset_text" maxLength={300} /></label>
            <label>Tillgångskonto<input name="asset_account" inputMode="numeric" placeholder="1220" style={{ maxWidth: '6rem' }} /></label>
            <label>Värde (kr)<input name="asset_value" inputMode="decimal" /></label>
            <label>Värdering<input name="valuation_note" maxLength={1000} placeholder="Hur värdet är bestämt" /></label></fieldset>
          <button>Registrera beslutet</button>
        </form></>}
    </div>
  );
}
