import Link from 'next/link';
import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr } from '@/lib/format';
import { overview } from '@/lib/services/savings';
import { addAction, statusAction } from './actions';

export const dynamic = 'force-dynamic';
const KIND = { growth: 'Ökad kostnad', fee: 'Avgifter och räntor', seats: 'Oanvända licenser', duplicate: 'Dubbla abonnemang' } as const;
const STATUS: Record<string, string> = { open: 'Pågår', done: 'Genomförd', dropped: 'Avbruten' };

export default async function Savings({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const o = await overview(company.id);
  const id = company.id;
  return (
    <div style={{ maxWidth: 1100 }}>
      <h1>Besparingsprogram</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Möjliga besparingar ur bokföringen de senaste tolv månaderna: kostnadskonton som ökat kraftigt, avgifter och räntor som går att undvika, oanvända licenser och flera abonnemang på samma konto.
        Gör om förslagen till åtgärder med ansvarig och mål – besparingen följs upp mot utfallet på kontot sedan åtgärden startade.</p>
      <div className="row">
        <div className="card stat"><div className="label">Möjlig besparing per år</div><div className="value sv-potential">{kr(o.potential)}</div></div>
        <div className="card stat"><div className="label">Mål för åtgärderna</div><div className="value">{kr(o.target)}</div></div>
      </div>
      <h2>Förslag</h2>
      <table className="sv-ideas"><thead><tr><th>Typ</th><th>Förslag</th><th className="num">Kostnad per år</th><th className="num">Möjlig besparing</th><th></th></tr></thead>
        <tbody>{o.ideas.map((i) => <tr key={i.key} className="sv-idea" data-kind={i.kind} data-account={i.account ?? ''}><td className="small">{KIND[i.kind]}</td><td>{i.title}<div className="small muted">{i.detail}</div></td><td className="num">{kr(i.yearly)}</td><td className="num sv-pot">{kr(i.potential)}</td>
          <td><form action={addAction.bind(null, id)}><input type="hidden" name="title" value={i.title} /><input type="hidden" name="account" value={i.account ?? ''} /><input type="hidden" name="target" value={String(i.potential / 100)} /><button className="link">Gör till åtgärd</button></form></td></tr>)}
          {!o.ideas.length && <tr><td colSpan={5} className="muted">Inga förslag just nu.</td></tr>}</tbody></table>

      <h2>Åtgärder</h2>
      <table className="sv-actions"><thead><tr><th>Åtgärd</th><th>Ansvarig</th><th className="num">Mål per år</th><th className="num">Faktisk besparing</th><th>Status</th><th></th></tr></thead>
        <tbody>{o.actions.map((a) => <tr key={a.id} className="sv-action" data-status={a.status}><td>{a.title}{a.account && <div className="small muted">Konto {a.account}, utgångsläge {kr(a.baseline)} kr per år, sedan {a.start}</div>}</td><td className="small">{a.responsible}</td>
          <td className="num">{kr(a.target)}</td><td className="num sv-actual">{a.actual == null ? (a.account ? 'Mäts efter första månaden' : '–') : kr(a.actual)}</td><td className="small">{STATUS[a.status]}{a.note && ` – ${a.note}`}</td>
          <td>{a.status === 'open' && <form action={statusAction.bind(null, id, a.id, 'done')} className="row" style={{ gap: '.25rem' }}><input name="note" placeholder="Kommentar" style={{ width: '9rem' }} /><button className="link">Klar</button></form>}</td></tr>)}
          {!o.actions.length && <tr><td colSpan={6} className="muted">Inga åtgärder ännu.</td></tr>}</tbody></table>
      <form action={addAction.bind(null, id)} className="row card">
        <label style={{ flex: '2 1 240px' }}>Ny åtgärd<input name="title" required maxLength={300} /></label><label>Konto<input name="account" inputMode="numeric" style={{ width: '6rem' }} /></label>
        <label>Besparing per år (kr)<input name="target" inputMode="decimal" style={{ width: '8rem' }} /></label><label>Ansvarig<input name="responsible" maxLength={150} /></label><div><button>Lägg till</button></div>
      </form>
      <p className="small"><Link href={`/c/${id}/leverantorer/inkopsanalys`}>Inköpsanalys</Link> · <Link href={`/c/${id}/leverantorer/abonnemang`}>Leverantörsabonnemang</Link></p>
    </div>
  );
}
