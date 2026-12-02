import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr } from '@/lib/format';
import { overview } from '@/lib/services/pay-equity';
import { assignAction, groupAction, surveyAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function PayEquity({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const sp = await searchParams;
  const { company } = await requireCompany(cid, { perm: 'payroll' });
  const now = new Date().getFullYear();
  const y0 = Number(sp.year);
  const year = Number.isInteger(y0) && y0 >= 2000 && y0 <= now + 1 ? y0 : now;
  const o = await overview(company.id, year);
  const id = company.id;
  const sex = (s: string | null) => (s === 'F' ? 'Kvinna' : s === 'M' ? 'Man' : '–');
  return (
    <div style={{ maxWidth: 1100 }}>
      <h1>Lönekartläggning {year}</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Diskrimineringslagen kräver att alla arbetsgivare varje år kartlägger och analyserar löner för att upptäcka osakliga skillnader mellan kvinnor och män.
        {o.documentationRequired ? ' Ni har minst tio anställda och ska dokumentera kartläggningen skriftligt.' : ' Med färre än tio anställda krävs ingen skriftlig dokumentation, men kartläggningen ska göras.'} Kön läses ut från personnumret och lönerna räknas om till heltid.</p>
      <p className="small no-print">År: {[now - 1, now].map((y) => <a key={y} href={`?year=${y}`} style={{ marginRight: '.5rem' }}>{y}</a>)}</p>
      <div className="row">
        <div className={`card stat ${o.survey?.done_at ? '' : 'warn'}`}><div className="label">Status</div><div className="value pe-status">{o.survey?.done_at ? `Klar ${o.survey.done_at}` : 'Inte klar'}</div></div>
        <div className={`card stat ${o.findings.length ? 'warn' : ''}`}><div className="label">Skillnader att analysera</div><div className="value pe-findings">{o.findings.length}</div></div>
        <div className={`card stat ${o.unassigned ? 'warn' : ''}`}><div className="label">Anställda utan grupp</div><div className="value pe-unassigned">{o.unassigned}</div></div>
      </div>
      <h2>Grupper med lika eller likvärdigt arbete</h2>
      <table className="small"><thead><tr><th>Grupp</th><th className="num">Nivå</th><th className="num">Kvinnor</th><th className="num">Män</th><th className="num">Snitt kvinnor</th><th className="num">Snitt män</th><th className="num">Skillnad</th><th>Kvinnodominerad</th></tr></thead>
        <tbody>{o.groups.map((g) => <tr key={g.id} className="pe-group" data-name={g.name}><td>{g.name}</td><td className="num">{g.level}</td><td className="num">{g.stat.women}</td><td className="num">{g.stat.men}</td>
          <td className="num">{kr(g.stat.avgWomen)}</td><td className="num">{kr(g.stat.avgMen)}</td><td className="num pe-diff">{g.stat.diffPct == null ? '–' : `${g.stat.diffPct.toLocaleString('sv-SE')} %`}</td><td>{g.stat.womenDominated ? 'Ja' : 'Nej'}</td></tr>)}
          {!o.groups.length && <tr><td colSpan={8} className="muted">Inga grupper ännu.</td></tr>}</tbody></table>
      <form action={groupAction.bind(null, id, year)} className="row card no-print">
        <label>Ny grupp<input name="name" required maxLength={150} placeholder="T.ex. Lagerarbete" /></label>
        <label>Nivå (1–10, arbetsvärdering)<input name="level" type="number" min={1} max={10} defaultValue={3} /></label>
        <div><button>Spara grupp</button></div>
      </form>
      {o.groups.length > 0 && <form action={assignAction.bind(null, id, year)} className="card stack no-print">
        <table className="small"><thead><tr><th>Anställd</th><th>Befattning</th><th>Kön</th><th>Grupp</th></tr></thead>
          <tbody>{o.employees.map((e) => <tr key={e.id} className="pe-emp" data-name={e.name}><td>{e.name}</td><td>{e.title}</td><td>{sex(e.sex)}</td>
            <td><select name={`group_${e.id}`} defaultValue={e.group_id ?? ''} aria-label={`Grupp för ${e.name}`}><option value="">–</option>{o.groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</select></td></tr>)}</tbody></table>
        <div><button>Spara grupper</button></div>
      </form>}
      <h2>Skillnader att analysera</h2>
      {o.findings.length ? <ul className="small">{o.findings.map((f, i) => <li key={i} className="pe-finding" data-kind={f.kind}>{f.text}</li>)}</ul> : <p className="muted small">Inga skillnader över {o.threshold.toLocaleString('sv-SE')} %.</p>}
      <h2>Analys och handlingsplan</h2>
      <form action={surveyAction.bind(null, id, year)} className="card stack">
        <label>Gräns för skillnad att analysera (%)<input name="threshold" defaultValue={String(o.threshold).replace('.', ',')} inputMode="decimal" style={{ maxWidth: '6rem' }} /></label>
        <label>Analys (är skillnaderna sakliga? t.ex. erfarenhet, marknadsläge, prestation)<textarea name="analysis" rows={5} maxLength={10000} defaultValue={o.survey?.analysis ?? ''} /></label>
        <label>Handlingsplan (lönejusteringar som behövs och när de ska göras – högst tre år)<textarea name="action_plan" rows={4} maxLength={10000} defaultValue={o.survey?.action_plan ?? ''} /></label>
        <label className="row"><input type="checkbox" name="done" defaultChecked={!!o.survey?.done_at} /> Kartläggningen för {year} är klar</label>
        <div className="no-print"><button>Spara kartläggning</button></div>
      </form>
    </div>
  );
}
