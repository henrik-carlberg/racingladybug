import Link from 'next/link';
import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { KINDS, type Kind } from '@/lib/attest-limits';
import { overview } from '@/lib/services/attest-limits';
import { delegateAction, limitAction, removeDelegationAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function AttestOrder({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { owner: true });
  const o = await overview(company.id);
  const id = company.id, kinds = Object.keys(KINDS) as Kind[];
  const cell = (u: number, k: Kind) => { const l = o.limits.find((x) => x.user_id === u && x.kind === k); return !l ? '–' : l.max_amount == null ? 'Obegränsat' : `${kr(l.max_amount)} kr`; };
  return (
    <div style={{ maxWidth: 1000 }}>
      <h1>Attestordning</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Beloppsgräns per person för attest av leverantörsfakturor, betalningar och utlägg. Så länge ingen gräns är upplagd för en typ gäller inga begränsningar. När typen har gränser får bara den som har attesträtt attestera eller betala – upp till sin gräns
        (ägare utan egen rad har obegränsad rätt). Under frånvaro kan en ersättare få samma attesträtt för en period. Kravet på två attester över <Link href={`/c/${id}/installningar`}>bolagets beloppsgräns</Link> gäller som tidigare.</p>
      <table className="ao-limits"><thead><tr><th>Person</th>{kinds.map((k) => <th key={k} className="num">{KINDS[k]}</th>)}</tr></thead>
        <tbody>{o.members.map((m) => <tr key={m.id} data-name={m.name}><td>{m.name}{m.role === 'owner' && <span className="small muted"> (ägare)</span>}</td>{kinds.map((k) => <td key={k} className="num" data-kind={k}>{cell(m.id, k)}</td>)}</tr>)}</tbody></table>
      <form action={limitAction.bind(null, id)} className="row card">
        <label>Person<select name="user_id">{o.members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></label>
        <label>Typ<select name="kind">{kinds.map((k) => <option key={k} value={k}>{KINDS[k]}</option>)}</select></label>
        <label>Högst (kr, tomt = obegränsat, - = ta bort)<input name="max_amount" inputMode="decimal" style={{ width: '9rem' }} /></label>
        <div><button>Spara attesträtt</button></div>
      </form>

      <h2>Ersättare vid frånvaro</h2>
      <ul className="small ao-delegations">{o.delegations.map((d) => <li key={d.id}>{d.to_name} ersätter {d.from_name} {d.from_date} – {d.to_date} <form action={removeDelegationAction.bind(null, id, d.id)} style={{ display: 'inline' }}><button className="link">Ta bort</button></form></li>)}
        {!o.delegations.length && <li className="muted">Inga ersättare upplagda.</li>}</ul>
      <form action={delegateAction.bind(null, id)} className="row card">
        <label>Frånvarande<select name="from_user">{o.members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></label>
        <label>Ersättare<select name="to_user">{o.members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></label>
        <label>Från<input type="date" name="from_date" defaultValue={today()} /></label><label>Till<input type="date" name="to_date" /></label>
        <div><button className="secondary">Lägg upp ersättare</button></div>
      </form>
      <p className="small"><Link href={`/c/${id}/kontinuitetsplan`}>Kontinuitetsplan</Link></p>
    </div>
  );
}
