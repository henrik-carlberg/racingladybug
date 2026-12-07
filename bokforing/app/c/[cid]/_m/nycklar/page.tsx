import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { KIND, overview } from '@/lib/services/keys';
import { addAction, issueAction, lostAction, receiptAction, returnAction } from './actions';

export const dynamic = 'force-dynamic';
const STATUS = { in_use: 'Utlämnad', in_stock: 'I förråd', lost: 'Borttappad' } as Record<string, string>;

export default async function Keys({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'payroll' });
  const o = await overview(company.id);
  const id = company.id;
  return (
    <div style={{ maxWidth: 1050 }}>
      <h1>Nycklar och passerkort</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Vem som har vilken nyckel, vilket passerkort eller vilken kod, med kvittens och återlämning. Nycklar som en anställd som slutat fortfarande har syns här och i slutchecklistan.</p>
      <div className="row">
        <div className="card stat"><div className="label">Utlämnade</div><div className="value ky-out">{o.out}</div></div>
        <div className={`card stat ${o.flagged ? 'warn' : ''}`}><div className="label">Att åtgärda</div><div className="value ky-flagged">{o.flagged}</div></div>
      </div>
      <form action={addAction.bind(null, id)} className="row card">
        <label>Typ<select name="kind">{Object.entries(KIND).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <label>Benämning<input name="label" required maxLength={150} placeholder="T.ex. Huvudentré" /></label>
        <label>Nummer<input name="serial" maxLength={100} /></label>
        <div><button>Lägg till</button></div>
      </form>
      <table className="small"><thead><tr><th>Typ</th><th>Benämning</th><th>Status</th><th>Innehavare</th><th></th></tr></thead>
        <tbody>{o.rows.map((r) => <tr key={r.id} className="ky-row" data-label={r.label} data-status={r.status}>
          <td>{KIND[r.kind]}</td><td>{r.label}{r.serial ? ` (${r.serial})` : ''}{r.flags.map((f) => <div key={f} className="small" style={{ color: 'var(--danger)' }}>{f}</div>)}</td>
          <td>{STATUS[r.status]}</td><td>{r.holder ? `${r.holder}${r.issued_on ? ` sedan ${r.issued_on}` : ''}${r.receipt ? ' · kvitterad' : ''}` : '–'}</td>
          <td>{r.status === 'in_stock' && <form action={issueAction.bind(null, id, r.id)} className="row" style={{ gap: '.3rem' }}>
              <select name="employee_id" aria-label="Anställd">{o.employees.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select>
              <label className="check small"><input type="checkbox" name="receipt" /> Kvitterad</label><button className="secondary">Lämna ut</button></form>}
            {r.status === 'in_use' && <div className="row" style={{ gap: '.3rem' }}>
              {!r.receipt && <form action={receiptAction.bind(null, id, r.id)}><button className="link">Kvittens</button></form>}
              <form action={returnAction.bind(null, id, r.id)}><button className="secondary">Återlämnad</button></form>
              <form action={lostAction.bind(null, id, r.id)}><button className="link">Borttappad</button></form></div>}</td>
        </tr>)}</tbody></table>
    </div>
  );
}
