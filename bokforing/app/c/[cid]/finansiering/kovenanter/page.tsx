import Link from 'next/link';
import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr } from '@/lib/format';
import { METRICS, type Metric } from '@/lib/covenants';
import { overview } from '@/lib/services/covenants';
import { addAction, certificateAction, removeAction } from './actions';

export const dynamic = 'force-dynamic';
const STATUS = { ok: ['✅', 'Uppfyllt'], warning: ['⚠️', 'Nära gränsen'], breach: ['⛔', 'Brutet'], unknown: ['–', 'Kan inte beräknas'] } as const;

export default async function Covenants({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company, user } = await requireCompany(cid, { perm: 'ledger' });
  const o = await overview(company.id);
  const id = company.id;
  const lenders = [...new Set(o.covenants.map((c) => c.lender).filter(Boolean))];
  const show = (m: Metric, v: number | null) => (v == null ? '–' : m === 'min_cash' ? kr(v) : v.toLocaleString('sv-SE'));
  return (
    <div style={{ maxWidth: 1100 }}>
      <h1>Lånevillkor och kovenanter</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Lägg in bankens finansiella villkor. De beräknas ur bokföringen – resultatposter för senaste tolv månaderna och balansen per dagen – och följs upp kvartal för kvartal.
        Trenden förlängs ett kvartal framåt så att du ser i tid om ett villkor riskerar att brytas. Ett brutet villkor ger banken rätt att säga upp lånet – kontakta banken innan det händer.</p>
      <table className="cv-list"><thead><tr><th>Villkor</th><th>Lån / långivare</th><th className="num">Gräns</th><th className="num">Nu</th><th className="num">Marginal</th><th className="num">Nästa kvartal (trend)</th><th>Status</th><th></th></tr></thead>
        <tbody>{o.covenants.map((c) => <tr key={c.id} className="cv-row" data-metric={c.metric} data-status={c.status}><td title={METRICS[c.metric].explain}>{c.label}</td><td className="small">{c.loan ?? ''}{c.lender && <div className="muted">{c.lender}</div>}</td>
          <td className="num">{METRICS[c.metric].min ? 'minst' : 'högst'} {c.fmtThreshold}</td><td className="num cv-value">{c.fmtValue}</td><td className="num cv-headroom">{c.headroom == null ? '–' : `${c.headroom.toLocaleString('sv-SE')} %`}</td><td className="num">{c.fmtProjected}</td>
          <td>{STATUS[c.status][0]} {STATUS[c.status][1]}</td><td><form action={removeAction.bind(null, id, c.id)}><button className="link">Ta bort</button></form></td></tr>)}
          {!o.covenants.length && <tr><td colSpan={8} className="muted">Inga villkor ännu.</td></tr>}</tbody></table>

      <h2>Lägg till villkor</h2>
      <form action={addAction.bind(null, id)} className="row card">
        <label>Nyckeltal<select name="metric">{(Object.keys(METRICS) as Metric[]).map((m) => <option key={m} value={m}>{METRICS[m].label} ({METRICS[m].min ? 'minst' : 'högst'})</option>)}</select></label>
        <label>Gräns (%, ggr eller kr)<input name="threshold" inputMode="decimal" required /></label>
        <label>Lån<select name="loan_id"><option value="">Hela bolaget</option>{o.loans.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></label>
        <label>Långivare<input name="lender" maxLength={150} /></label>
        <div><button>Lägg till</button></div>
      </form>

      <h2>Kvartal för kvartal</h2>
      <table className="small cv-history"><thead><tr><th>Per</th>{(Object.keys(METRICS) as Metric[]).map((m) => <th key={m} className="num">{METRICS[m].label}</th>)}</tr></thead>
        <tbody>{o.metrics.map((r) => <tr key={r.date}><td>{r.date}</td>{(Object.keys(METRICS) as Metric[]).map((m) => <td key={m} className="num">{show(m, r[m])}</td>)}</tr>)}</tbody></table>

      {o.covenants.length > 0 && <><h2>Kovenantintyg till banken</h2>
        <form action={certificateAction.bind(null, id)} className="row card">
          <label>Långivare<select name="lender"><option value="">Alla villkor</option>{lenders.map((l) => <option key={l} value={l}>{l}</option>)}</select></label>
          <label>Undertecknare<input name="signer_name" defaultValue={user.name} required /></label>
          <label>E-post<input name="signer_email" type="email" defaultValue={user.email} required /></label>
          <div><button>Skapa och skicka för signering</button></div>
        </form>
        {o.certificates.length > 0 && <ul className="small cv-certs">{o.certificates.map((c) => <li key={c.id}>{c.as_of}{c.lender && ` – ${c.lender}`} {c.document_id && <Link href={`/c/${id}/dokument/${c.document_id}`}>Visa dokument</Link>}</li>)}</ul>}</>}
      <p className="small"><Link href={`/c/${id}/finansiering`}>Till lån och finansiering</Link></p>
    </div>
  );
}
