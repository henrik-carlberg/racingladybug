import Link from 'next/link';
import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { overview } from '@/lib/services/agm';
import { dividendAction, filedAction, meetingAction, noticeAction } from './actions';

export const dynamic = 'force-dynamic';
const ICON = { done: '✅', todo: '⬜', warn: '⚠️', late: '⛔' } as const;

export default async function Agm({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const sp = await searchParams;
  const o = await overview(company.id, Number(sp.fy) || null);
  const id = company.id, t = today();
  if (!o.fy) return <div><h1>Årsstämma</h1><p>Det finns inget avslutat räkenskapsår ännu.</p></div>;
  const fy = o.fy.id;
  return (
    <div style={{ maxWidth: 1000 }}>
      <h1>Årsstämma för räkenskapsåret {o.fy.start} – {o.fy.end}</h1>
      <Flash searchParams={searchParams} />
      {o.years.length > 1 && <p className="small">{o.years.map((y) => <Link key={y.id} href={`?fy=${y.id}`} style={{ marginRight: '.75rem' }}>{y.start.slice(0, 4)}{y.start.slice(0, 4) !== y.end.slice(0, 4) ? `/${y.end.slice(2, 4)}` : ''}</Link>)}</p>}
      <p className="small">Ordinarie stämma ska hållas inom sex månader efter räkenskapsårets slut – senast <strong>{o.dates.agmBy}</strong>. Kallelse skickas tidigast sex och senast fyra veckor före stämman (om bolagsordningen inte säger annat).
        Stämman fastställer resultat- och balansräkningen, beslutar om vinstdisposition och ansvarsfrihet. Årsredovisningen med fastställelseintyg skickas till Bolagsverket inom en månad – senast {o.dates.fileLatest}.</p>
      <ul className="stack agm-steps" style={{ listStyle: 'none', padding: 0 }}>{o.steps.map((s) => <li key={s.key} className={`card agm-step ${s.status === 'late' ? 'warn' : ''}`} data-key={s.key} data-status={s.status}>{ICON[s.status]} <strong>{s.label}</strong> <span className="small muted">{s.detail}</span></li>)}</ul>

      <h2>Stämman</h2>
      {o.meeting ? <p className="agm-meeting">{o.meeting.date}{o.meeting.place && `, ${o.meeting.place}`} · <Link href={`/c/${id}/styrelsemoten`}>Dagordning, beslut och protokoll</Link></p>
        : <form action={meetingAction.bind(null, id, fy)} className="row card">
          <label>Datum<input type="date" name="date" required /></label><label>Plats<input name="place" maxLength={200} /></label>
          {o.meetings.length > 0 && <label>eller befintlig<select name="meeting_id"><option value="">–</option>{o.meetings.map((m) => <option key={m.id} value={m.id}>{m.date}</option>)}</select></label>}
          <div><button>Planera årsstämman</button></div></form>}
      {o.meeting && o.dates.noticeFrom && <form action={noticeAction.bind(null, id, fy)} className="row card">
        <span className="small" style={{ flex: '2 1 240px' }}>Kallelse {o.dates.noticeFrom} – {o.dates.noticeTo}{o.plan?.notice_sent_on ? ` · skickad ${o.plan.notice_sent_on}` : ''}</span>
        <label>Skickad<input type="date" name="date" defaultValue={o.plan?.notice_sent_on ?? t} /></label><div><button className="secondary">Registrera kallelsen</button></div></form>}

      <h2>Röstlängd</h2>
      {o.roll.length ? <table className="small agm-roll"><thead><tr><th>Aktieägare</th><th>Person-/orgnr</th><th className="num">Aktier</th><th className="num">Röster</th><th>Närvarande</th></tr></thead>
        <tbody>{o.roll.map((r) => <tr key={r.name + r.holder_id} data-name={r.name}><td>{r.name}</td><td>{r.holder_id}</td><td className="num">{r.shares.toLocaleString('sv-SE')}</td><td className="num">{r.votePct.toLocaleString('sv-SE')} %</td><td>☐</td></tr>)}</tbody></table>
        : <p className="small muted">Aktieboken är inte upplagd – <Link href={`/c/${id}/aktiebok`}>lägg upp aktieboken</Link> så skapas röstlängden från den.</p>}

      <h2>Utdelning</h2>
      {o.plan?.dividend_voucher_id ? <p className="agm-dividend">Beslutad utdelning är bokförd – <Link href={`/c/${id}/verifikationer/${o.plan.dividend_voucher_id}`}>verifikationen</Link>. Utbetalning görs under <Link href={`/c/${id}/agare#utdelning`}>Ägare och utdelning</Link>.</p>
        : o.meeting ? <form action={dividendAction.bind(null, id, fy)} className="row card"><span className="small" style={{ flex: '2 1 240px' }}>Fritt eget kapital: {kr(o.free)} kr. Bokförs per stämmodagen {o.meeting.date} (2091 → 2898).</span>
          <label>Beslutad utdelning (kr)<input name="amount" inputMode="decimal" required /></label><div><button className="secondary">Bokför beslutet</button></div></form>
          : <p className="small muted">Planera stämman först.</p>}

      <h2>Bolagsverket</h2>
      <form action={filedAction.bind(null, id, fy)} className="row card"><span className="small" style={{ flex: '2 1 240px' }}>Årsredovisningen och fastställelseintyget ska vara inskickade senast {o.dates.fileBy}.{o.plan?.filed_on ? ` Inskickad ${o.plan.filed_on}.` : ''}</span>
        <label>Inskickad<input type="date" name="date" defaultValue={o.plan?.filed_on ?? t} /></label><div><button className="secondary">Registrera inlämningen</button></div></form>
    </div>
  );
}
