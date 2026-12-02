import Link from 'next/link';
import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr } from '@/lib/format';
import { PRIORITY, type Priority } from '@/lib/payment-priority';
import { overview } from '@/lib/services/payment-priority';
import { answerAction, priorityAction, requestAction } from './actions';

export const dynamic = 'force-dynamic';
const KIND = { tax: 'Skatt', salary: 'Lön', supplier: 'Leverantör' } as const;

export default async function PaymentPriority({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'payments' });
  const o = await overview(company.id);
  const id = company.id;
  return (
    <div style={{ maxWidth: 1100 }}>
      <h1>Betalningsprioritering</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Vad som ska betalas de kommande {o.horizon} dagarna jämfört med kassan och kundfakturor som förfaller under perioden. Räcker inte pengarna betalas skatter och löner först, sedan kritiska leverantörer,
        förfallna fakturor och resten efter förfallodag. Det som inte ryms föreslås skjutas upp till nästa väntade inbetalning – be leverantören om anstånd i god tid.</p>
      <div className="row">
        <div className="card stat"><div className="label">Kassa och bank</div><div className="value">{kr(o.cash)}</div></div>
        <div className="card stat"><div className="label">Väntade inbetalningar</div><div className="value">{kr(o.inflows)}</div></div>
        <div className="card stat"><div className="label">Att betala</div><div className="value">{kr(o.total)}</div></div>
        <div className={`card stat ${o.gap < 0 ? 'warn' : ''}`}><div className="label">{o.gap < 0 ? 'Underskott' : 'Räcker'}</div><div className="value pp-gap">{kr(o.gap)}</div></div>
      </div>
      <table className="pp-plan"><thead><tr><th>#</th><th>Typ</th><th>Mottagare</th><th>Förfaller</th><th className="num">Belopp</th><th>Förslag</th><th className="num">Kvar efter</th></tr></thead>
        <tbody>{o.plan.map((p, i) => <tr key={p.id} className="pp-row" data-name={p.name} data-pay={p.pay ? '1' : '0'}><td>{i + 1}</td><td className="small">{KIND[p.kind]}{p.kind === 'supplier' && p.priority !== 'normal' && ` · ${PRIORITY[p.priority].toLowerCase()}`}</td><td>{p.name}{p.number && <span className="small muted"> {p.number}</span>}</td>
          <td className={p.overdue ? 'neg' : ''}>{p.due}</td><td className="num">{kr(p.amount)}</td><td className="small">{p.pay ? 'Betala' : `Skjut upp${p.postponeTo ? ` till ${p.postponeTo}` : ''}`}{p.deferral && ` · anstånd ${p.deferral.split(':')[0] === 'agreed' ? 'beviljat' : p.deferral.split(':')[0] === 'declined' ? 'nekat' : 'begärt'}`}</td><td className="num">{kr(p.leftAfter)}</td></tr>)}
          {!o.plan.length && <tr><td colSpan={7} className="muted">Inget att betala de närmaste {o.horizon} dagarna.</td></tr>}</tbody></table>

      {o.letters.length > 0 && <><h2>Be om anstånd</h2>
        {o.letters.map((l) => <section key={l.supplierId} className="card stack pp-letter" data-supplier={l.supplier} style={{ marginBottom: '.75rem' }}>
          <strong>{l.supplier}</strong>
          <textarea readOnly rows={6} defaultValue={l.text} />
          <div className="row">{l.email && <a className="button secondary" href={`mailto:${l.email}?subject=${encodeURIComponent('Förfrågan om anstånd')}&body=${encodeURIComponent(l.text)}`}>Öppna i e-post</a>}
            <form action={requestAction.bind(null, id)} className="row"><input type="hidden" name="invoice_ids" value={l.invoiceIds.join(',')} /><label>Föreslaget datum<input type="date" name="proposed" defaultValue={l.proposed} /></label><button>Registrera att anstånd är begärt</button></form></div>
        </section>)}</>}

      {o.deferrals.length > 0 && <><h2>Förfrågningar om anstånd</h2>
        <table className="small pp-deferrals"><tbody>{o.deferrals.map((d) => <tr key={d.id} data-status={d.status}><td>{d.supplier}</td><td>Faktura {d.number}</td><td>{d.original_due} → {d.proposed_due}</td><td>{d.status === 'requested' ? 'Väntar på svar' : d.status === 'agreed' ? 'Beviljat' : 'Nekat'}</td>
          <td>{d.status === 'requested' && <><form action={answerAction.bind(null, id, d.id, true)} style={{ display: 'inline' }}><button className="link">Beviljat</button></form> · <form action={answerAction.bind(null, id, d.id, false)} style={{ display: 'inline' }}><button className="link">Nekat</button></form></>}</td></tr>)}</tbody></table></>}

      <h2>Leverantörernas prioritet</h2>
      <table className="small pp-suppliers"><tbody>{o.suppliers.map((s) => <tr key={s.id} data-name={s.name}><td>{s.name}</td><td><form action={priorityAction.bind(null, id, s.id)} className="row" style={{ gap: '.25rem' }}>
        <select name="priority" defaultValue={s.priority}>{(Object.keys(PRIORITY) as Priority[]).map((k) => <option key={k} value={k}>{PRIORITY[k]}</option>)}</select><button className="link">Spara</button></form></td></tr>)}</tbody></table>
      <p className="small"><Link href={`/c/${id}/leverantorsfakturor/betalning`}>Till betalningar</Link></p>
    </div>
  );
}
