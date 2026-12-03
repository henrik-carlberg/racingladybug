import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { ISSUE_LABELS } from '@/lib/vat-group';
import { overview } from '@/lib/services/vat-group';
import { groupAction, leaveAction, memberAction, reportedAction, returnAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function VatGroup({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const sp = await searchParams;
  const period = typeof sp.period === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(sp.period) ? sp.period : today().slice(0, 7);
  const o = await overview(company.id, period);
  const id = company.id;
  return (
    <div style={{ maxWidth: 1150 }}>
      <h1>Mervärdesskattegrupp</h1>
      <Flash searchParams={searchParams} />
      <p className="small">I en mervärdesskattegrupp ses företagen som en enda momsskyldig. Omsättning mellan medlemmarna är utanför momsen, och grupphuvudmannen redovisar och betalar momsen för hela gruppen under gruppens momsregistreringsnummer.
        Bara företag som står under Finansinspektionens direkta tillsyn och har fast etableringsställe i Sverige kan ingå (Skatteverkets ställningstagande 2025). Ett företag kan bara ingå i en grupp, och ändringar anmäls till Skatteverket av grupphuvudmannen.</p>
      <form action={groupAction.bind(null, id)} className="card">
        <div className="row">
          <label>Gruppens momsregistreringsnummer<input name="group_vat_no" defaultValue={o.group?.group_vat_no ?? ''} placeholder="SE…" maxLength={20} /></label>
          <label>Registrerad<input type="date" name="registered_on" defaultValue={o.group?.registered_on ?? ''} /></label>
          <label className="row small"><input type="checkbox" name="head_fi_supervised" defaultChecked={o.group?.head_fi_supervised ?? false} /> Grupphuvudmannen står under Finansinspektionens tillsyn</label>
          <button className="secondary">Spara gruppen</button>
        </div>
      </form>
      {(o.flagged.sales.length + o.flagged.purchases.length) > 0 && <div className="card vg-flagged">
        <h2>Moms på fakturor inom gruppen</h2>
        <p className="small bad">Omsättning mellan medlemmarna ska inte ha moms. Kreditera och fakturera om utan moms.</p>
        <ul className="small">{o.flagged.sales.map((f) => <li key={`s${f.id}`} className="vg-flag">Kundfaktura {f.number} {f.date} till {f.party}: moms {kr(f.vat)} kr</li>)}
          {o.flagged.purchases.map((f) => <li key={`p${f.id}`} className="vg-flag">Leverantörsfaktura {f.number} {f.date} från {f.party}: moms {kr(f.vat)} kr</li>)}</ul></div>}
      <h2>Medlemmar</h2>
      <table className="small"><thead><tr><th>Företag</th><th>Org.nr</th><th>Ingår</th><th>Villkor</th><th>Anmälan</th><th></th></tr></thead>
        <tbody>
          <tr><td>{o.head.name} <span className="muted">(grupphuvudman)</span></td><td>{o.head.orgnr}</td><td>–</td>
            <td>{o.head.issues.length ? <span className="bad">{o.head.issues.map((i) => ISSUE_LABELS[i]).join(', ')}</span> : <span className="good">Uppfyllda</span>}</td><td></td><td></td></tr>
          {o.members.map((m) => <tr key={m.id} className="vg-member" data-name={m.name} data-issues={m.issues.join(',')}>
            <td>{m.name}</td><td>{m.orgnr}</td><td>{m.joined_on}{m.left_on ? ` – ${m.left_on}` : ''}</td>
            <td>{m.issues.length ? <span className="bad">{m.issues.map((i) => ISSUE_LABELS[i]).join(', ')}</span> : <span className="good">Uppfyllda</span>}</td>
            <td>{m.change_reported ? <span className="good">Anmäld</span> : <form action={reportedAction.bind(null, id, m.id)}><button className="secondary vg-report">Anmäld till Skatteverket</button></form>}</td>
            <td>{!m.left_on && <form action={leaveAction.bind(null, id, m.id)} className="row"><input type="date" name="left_on" defaultValue={today()} aria-label="Utträde" /><button className="secondary">Utträde</button></form>}</td></tr>)}
        </tbody></table>
      <form action={memberAction.bind(null, id)} className="card">
        <div className="row">
          <label>Företag<input name="name" maxLength={200} required /></label>
          <label>Organisationsnummer<input name="orgnr" maxLength={20} required /></label>
          <label>Ingår från<input type="date" name="joined_on" defaultValue={today()} required /></label>
          <label className="row small"><input type="checkbox" name="fi_supervised" defaultChecked /> Finansinspektionens tillsyn</label>
          <label className="row small"><input type="checkbox" name="se_establishment" defaultChecked /> Fast etableringsställe i Sverige</label>
          <button>Lägg till medlem</button>
        </div>
      </form>
      <h2>Gruppens momsdeklaration {period}</h2>
      <form className="row small" method="get"><input type="month" name="period" defaultValue={period} aria-label="Period" /><button className="secondary">Visa</button></form>
      <table className="small"><thead><tr><th>Företag</th><th className="num">Utgående moms</th><th className="num">Ingående moms</th><th></th></tr></thead>
        <tbody>
          <tr><td>{o.head.name} <span className="muted">(ur bokföringen)</span></td><td className="num">{kr(o.head.output)}</td><td className="num">{kr(o.head.input)}</td><td></td></tr>
          {o.members.filter((m) => m.active).map((m) => <tr key={m.id} className="vg-return" data-name={m.name}>
            <td>{m.name}{!m.saved && <span className="bad"> – saknas</span>}</td>
            <td colSpan={3}><form action={returnAction.bind(null, id, period, m.id)} className="row">
              <input name="output_vat" inputMode="decimal" defaultValue={m.saved ? (m.output / 100).toFixed(2).replace('.', ',') : ''} aria-label="Utgående moms" style={{ maxWidth: '8rem' }} />
              <input name="input_vat" inputMode="decimal" defaultValue={m.saved ? (m.input / 100).toFixed(2).replace('.', ',') : ''} aria-label="Ingående moms" style={{ maxWidth: '8rem' }} />
              <button className="secondary">Spara</button></form></td></tr>)}
        </tbody>
        <tfoot><tr><th>Gruppen totalt</th><th className="num vg-output">{kr(o.ret.output)}</th><th className="num vg-input">{kr(o.ret.input)}</th><th className="num">Att betala <span className="vg-topay">{kr(o.ret.toPay)}</span></th></tr></tfoot></table>
      {o.missing > 0 && <p className="small bad vg-missing">{o.missing} medlemmar saknar uppgifter för perioden.</p>}
    </div>
  );
}
