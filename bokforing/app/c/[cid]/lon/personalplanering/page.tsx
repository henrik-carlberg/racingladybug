import Link from 'next/link';
import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr } from '@/lib/format';
import { overview } from '@/lib/services/headcount';
import { addAction, removeAction, settingsAction, transferAction } from './actions';

export const dynamic = 'force-dynamic';
const KIND = { hire: 'Nyanställning', leave: 'Avgång', raise: 'Lönerevision' } as const;
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'maj', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];
const label = (m: string) => `${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;

export default async function Headcount({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const ctx = await requireCompany(cid, { perm: 'payroll' });
  const o = await overview(ctx.company.id);
  const id = ctx.company.id;
  return (
    <div style={{ maxWidth: 1100 }}>
      <h1>Personalplanering</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Dagens anställda med sina månadslöner plus planerade nyanställningar, avgångar och lönerevisioner. Kostnaden per månad räknas med semester ({o.rates.vacation_pct.toLocaleString('sv-SE')} %),
        arbetsgivaravgifter ({o.rates.fee_pct.toLocaleString('sv-SE')} % på lön och semester) och tjänstepension ({o.rates.pension_pct.toLocaleString('sv-SE')} %). Jämförs med personalbudgeten och kan föras över till budget och likviditetsprognos.</p>
      <div className="row">
        <div className="card stat"><div className="label">Personalkostnad 12 månader enligt plan</div><div className="value hp-total">{kr(o.total)}</div></div>
        <div className="card stat"><div className="label">Utan planerade förändringar</div><div className="value hp-base">{kr(o.baseTotal)}</div></div>
        <div className="card stat"><div className="label">Bokfört senaste 12 månaderna</div><div className="value">{kr(o.actual12)}</div></div>
      </div>
      <table className="hp-months"><thead><tr><th>Månad</th><th className="num">Antal</th><th className="num">Löner</th><th className="num">Semester</th><th className="num">Avgifter</th><th className="num">Pension</th><th className="num">Totalt</th><th className="num">Förändring</th><th className="num">Budget</th></tr></thead>
        <tbody>{o.rows.map((r) => <tr key={r.month} className="hp-row" data-month={r.month}><td>{label(r.month)}</td><td className="num hp-count">{r.headcount}</td><td className="num">{kr(r.salary)}</td><td className="num">{kr(r.vacation)}</td><td className="num">{kr(r.fees)}</td><td className="num">{kr(r.pension)}</td>
          <td className="num hp-month-total"><strong>{kr(r.total)}</strong></td><td className="num hp-delta">{kr(r.delta)}</td><td className={`num ${r.budget != null && r.total > r.budget ? 'neg' : ''}`}>{r.budget == null ? '' : kr(r.budget)}</td></tr>)}</tbody></table>

      <h2>Planerade förändringar</h2>
      <table className="small hp-plan"><tbody>{o.plan.map((p) => <tr key={p.id} data-kind={p.kind}><td>{label(p.month)}</td><td>{KIND[p.kind]}</td><td>{p.employee ?? p.title}</td><td className="num">{p.amount ? `${kr(p.amount)} kr/mån` : ''}</td><td><form action={removeAction.bind(null, id, p.id)}><button className="link">Ta bort</button></form></td></tr>)}
        {!o.plan.length && <tr><td className="muted">Inga planerade förändringar.</td></tr>}</tbody></table>
      <form action={addAction.bind(null, id)} className="row card">
        <label>Typ<select name="kind"><option value="hire">Nyanställning</option><option value="leave">Avgång</option><option value="raise">Lönerevision</option></select></label>
        <label>Från månad<input name="start_month" placeholder="ÅÅÅÅ-MM" defaultValue={o.months[1]} required pattern="\d{4}-\d{2}" style={{ width: '7rem' }} /></label>
        <label>Anställd<select name="employee_id"><option value="">– (nyanställning)</option>{o.staff.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select></label>
        <label>Befattning<input name="title" maxLength={150} placeholder="T.ex. Säljare" /></label>
        <label>Månadslön / höjning (kr)<input name="amount" inputMode="decimal" style={{ width: '8rem' }} /></label>
        <div><button>Lägg till i planen</button></div>
      </form>

      <h2>Personal i slutet av perioden ({o.endRoster.length})</h2>
      <ul className="small hp-roster">{o.endRoster.map((r) => <li key={r.key}>{r.name}: {kr(r.salary)} kr/mån{r.planned ? ' (enligt plan)' : ''}</li>)}</ul>

      <h2>Antaganden</h2>
      <form action={settingsAction.bind(null, id)} className="row card">
        <label>Semester %<input name="vacation_pct" inputMode="decimal" defaultValue={String(o.rates.vacation_pct)} /></label>
        <label>Arbetsgivaravgift %<input name="fee_pct" inputMode="decimal" defaultValue={String(o.rates.fee_pct)} /></label>
        <label>Tjänstepension %<input name="pension_pct" inputMode="decimal" defaultValue={String(o.rates.pension_pct)} /></label>
        <div><button>Spara antaganden</button></div>
      </form>
      {ctx.can('ledger') && <form action={transferAction.bind(null, id)} className="card row">
        <span className="small" style={{ flex: '1 1 300px' }}>Planen skrivs in i resultatbudgeten per månad (7210 löner och semester, 7510 arbetsgivaravgifter, 7411 pension). Är likviditetsmodulen aktiv läggs förändringen mot dagens personal in som planerade utbetalningar.</span>
        <div><button>För över till budget och likviditet</button></div>
      </form>}
      <p className="small"><Link href={`/c/${id}/rapporter/budget`}>Till budgeten</Link></p>
    </div>
  );
}
