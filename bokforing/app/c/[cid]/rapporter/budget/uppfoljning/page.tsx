import Link from 'next/link';
import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { followup } from '@/lib/services/budget-followup';
import { noteAction, settingsAction } from './actions';

export const dynamic = 'force-dynamic';
const MONTHS = ['januari', 'februari', 'mars', 'april', 'maj', 'juni', 'juli', 'augusti', 'september', 'oktober', 'november', 'december'];

export default async function BudgetFollowup({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const sp = await searchParams;
  const t = today();
  const prev = (() => { const y = Number(t.slice(0, 4)), m = Number(t.slice(5, 7)); return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`; })();
  const p = /^\d{4}-(0[1-9]|1[0-2])$/.test(String(sp.period ?? '')) ? String(sp.period) : prev;
  const year = Number(p.slice(0, 4)), month = Number(p.slice(5, 7));
  const o = await followup(company.id, year, month);
  const id = company.id;
  return (
    <div style={{ maxWidth: 1150 }}>
      <h1>Budgetuppföljning {MONTHS[month - 1]} {year}</h1>
      <Flash searchParams={searchParams} />
      <form className="row card"><label>Månad<input name="period" defaultValue={p} placeholder="ÅÅÅÅ-MM" style={{ width: '7rem' }} /></label><div><button className="secondary">Visa</button></div></form>
      <p className="small">Utfall mot budget per konto för månaden och hittills i år. Avvikelser på minst {kr(o.settings.threshold_amount)} kr och {o.settings.threshold_pct.toLocaleString('sv-SE')} % flaggas och ska förklaras med orsak och åtgärd.
        Förklaringarna följer med i styrelsepaketet för perioden.</p>
      {!o.hasBudget && <p className="warn">Det finns ingen budget för {year}. <Link href={`/c/${id}/rapporter/budget?year=${year}`}>Lägg in budgeten</Link>.</p>}
      <div className={`card ${o.missing ? 'warn' : ''} bf-summary`}><strong className="bf-flagged">{o.flagged.length}</strong> avvikelser över tröskeln · <strong className="bf-missing">{o.missing}</strong> saknar förklaring</div>
      <table className="bf-rows"><thead><tr><th>Konto</th><th className="num">Budget</th><th className="num">Utfall</th><th className="num">Avvikelse</th><th className="num">%</th><th className="num">Hittills i år</th><th>Förklaring</th></tr></thead>
        <tbody>{o.rows.map((r) => <tr key={r.account} className="bf-row" data-account={r.account} data-flagged={r.flagged ? '1' : '0'}>
          <td>{r.account} {r.name}</td><td className="num">{kr(r.budget)}</td><td className="num">{kr(r.actual)}</td><td className={`num ${r.favorable ? '' : 'neg'}`}>{kr(r.diff)}</td><td className="num">{r.pct == null ? '–' : `${r.pct.toLocaleString('sv-SE')} %`}</td><td className="num">{kr(r.ytdDiff)}</td>
          <td className="small">{r.flagged || r.note ? <form action={noteAction.bind(null, id)} className="stack" style={{ gap: '.25rem' }}>
            <input type="hidden" name="year" value={year} /><input type="hidden" name="month" value={month} /><input type="hidden" name="account" value={r.account} />
            <input name="explanation" defaultValue={r.note?.explanation ?? ''} placeholder="Orsak" required maxLength={1000} />
            <div className="row" style={{ gap: '.25rem' }}><input name="action" defaultValue={r.note?.action ?? ''} placeholder="Åtgärd" maxLength={1000} />
              <select name="responsible_id" defaultValue={r.note?.responsible_id ? String(r.note.responsible_id) : ''}><option value="">Ansvarig</option>{o.members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select>
              <button className="link">Spara</button></div></form> : ''}</td></tr>)}
          {!o.rows.length && <tr><td colSpan={7} className="muted">Ingen budget eller inget utfall för månaden.</td></tr>}</tbody></table>
      <p className="small">Intäkter {kr(o.totals.revenue)} kr mot budget {kr(o.totals.budgetRevenue)} kr · kostnader {kr(o.totals.costs)} kr mot budget {kr(o.totals.budgetCosts)} kr.</p>
      <h2>Tröskel</h2>
      <form action={settingsAction.bind(null, id)} className="row card">
        <label>Minst procent<input name="threshold_pct" inputMode="decimal" defaultValue={String(o.settings.threshold_pct)} /></label>
        <label>Minst belopp (kr)<input name="threshold_amount" inputMode="decimal" defaultValue={String(o.settings.threshold_amount / 100)} /></label>
        <div><button>Spara tröskel</button></div>
      </form>
      <p className="small"><Link href={`/c/${id}/rapporter/budget?year=${year}`}>Till budgeten</Link> · <Link href={`/c/${id}/styrelsepaket`}>Till styrelsepaket</Link></p>
    </div>
  );
}
