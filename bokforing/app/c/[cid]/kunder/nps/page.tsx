import Link from 'next/link';
import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { group } from '@/lib/nps';
import { overview } from '@/lib/services/nps';
import { followAction, sendAction, settingsAction } from './actions';

export const dynamic = 'force-dynamic';
const G = { promoter: 'Ambassadör', passive: 'Passiv', detractor: 'Kritiker' } as const;

export default async function Nps({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'invoicing' });
  const o = await overview(company.id);
  const id = company.id, s = o.settings;
  return (
    <div style={{ maxWidth: 1100 }}>
      <h1>Kundundersökning (NPS)</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Fråga kunderna hur troligt det är att de rekommenderar er (0–10). NPS är andelen ambassadörer (9–10) minus andelen kritiker (0–6) de senaste tolv månaderna.
        Enkäten kan skickas automatiskt några dagar efter att en faktura betalats – högst en gång per period och kund – eller manuellt. Följ upp kritikerna.</p>
      <div className="row">
        <div className="card stat"><div className="label">NPS (12 månader)</div><div className="value nps-value">{o.nps == null ? '–' : o.nps}</div></div>
        <div className="card stat"><div className="label">Svar</div><div className="value">{o.answered} av {o.sent}</div></div>
        <div className={`card stat ${o.detractors.length ? 'warn' : ''}`}><div className="label">Kritiker att följa upp</div><div className="value nps-open">{o.detractors.length}</div></div>
      </div>
      {o.trend.length > 0 && <table className="small nps-trend"><tbody><tr><th>Månad</th>{o.trend.map((t) => <td key={t.month} className="num">{t.month}</td>)}</tr><tr><th>NPS</th>{o.trend.map((t) => <td key={t.month} className="num">{t.nps}</td>)}</tr><tr><th>Svar</th>{o.trend.map((t) => <td key={t.month} className="num">{t.answers}</td>)}</tr></tbody></table>}

      {o.detractors.length > 0 && <><h2>Följ upp</h2>
        {o.detractors.map((d) => <section key={d.id} className="card stack nps-detractor" data-customer={d.customer} style={{ marginBottom: '.5rem' }}>
          <div><strong>{d.customer}</strong> gav <strong>{d.score}</strong> ({d.answered}){d.comment && <> – ”{d.comment}”</>}</div>
          <form action={followAction.bind(null, id, d.id)} className="row"><input name="note" placeholder="Vad gjordes?" required style={{ flex: '2 1 300px' }} /><button>Registrera uppföljning</button></form></section>)}</>}

      <h2>Per kund</h2>
      <table className="nps-customers"><thead><tr><th>Kund</th><th className="num">Svar</th><th className="num">Senaste</th><th className="num">Snitt</th><th>Grupp</th></tr></thead>
        <tbody>{o.perCustomer.map((c) => <tr key={c.id} data-name={c.name}><td>{c.name}</td><td className="num">{c.answers}</td><td className="num">{c.last}</td><td className="num">{c.avg.toLocaleString('sv-SE')}</td><td>{G[group(c.last)]}</td></tr>)}
          {!o.perCustomer.length && <tr><td colSpan={5} className="muted">Inga svar ännu.</td></tr>}</tbody></table>
      <p className="small"><Link href={`/c/${id}/lonsamhet`}>Kundlönsamhet</Link> · <Link href={`/c/${id}/kunder/koncentration`}>Kundkoncentration</Link></p>

      <h2>Skicka enkät</h2>
      <form action={sendAction.bind(null, id)} className="row card"><label>Kund<select name="customer_id">{o.customers.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.email})</option>)}</select></label><div><button>Skicka enkät</button></div>
        {!o.mail && <span className="small muted">E-post är inte konfigurerad – länken visas så att du kan skicka den själv.</span>}</form>

      <h2>Inställningar</h2>
      <form action={settingsAction.bind(null, id)} className="card stack">
        <label className="small"><input type="checkbox" name="enabled" defaultChecked={s.enabled} /> Skicka automatiskt efter betald faktura</label>
        <div className="row"><label>Dagar efter betalning<input name="delay_days" type="number" min={0} max={60} defaultValue={s.delay_days} /></label><label>Minst dagar mellan enkäter till samma kund<input name="min_days_between" type="number" min={7} max={730} defaultValue={s.min_days_between} /></label></div>
        <label>Fråga<input name="question" defaultValue={s.question} maxLength={300} /></label>
        <div><button>Spara</button></div>
      </form>
    </div>
  );
}
