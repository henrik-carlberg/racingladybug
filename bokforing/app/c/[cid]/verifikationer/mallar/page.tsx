import Link from 'next/link';
import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { FREQ } from '@/lib/voucher-templates';
import { overview } from '@/lib/services/voucher-templates';
import { confirmAction, createAction, removeAction, skipAction, updateAction, useAction } from './actions';

export const dynamic = 'force-dynamic';
const STATUS: Record<string, string> = { pending: 'Väntar på bekräftelse', booked: 'Bokförd', skipped: 'Överhoppad' };

export default async function Templates({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const o = await overview(company.id);
  const id = company.id, b = `/c/${id}`, t = today();
  return (
    <div style={{ maxWidth: 1100 }}>
      <h1>Verifikationsmallar</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Spara verifikationer som återkommer – hyra, avskrivningar, periodiseringar, löneskatt – som mallar med fasta belopp eller procent av ett grundbelopp. En mall kan schemaläggas:
        varje gång den förfaller skapas ett utkast att bekräfta, eller så bokförs den direkt. Ligger datumet i en låst period eller saknas räkenskapsår blir det ett utkast med förklaring i stället.
        Du kan också spara en befintlig verifikation som mall från verifikationens sida.</p>

      {o.pending.length > 0 && <><h2>Att bekräfta</h2>
        <table className="vt-pending"><tbody>{o.pending.map((r) => <tr key={r.id} className="vt-run" data-name={r.name}><td>{r.date}</td><td>{r.name}</td><td className="small warn">{r.note}</td>
          <td><form action={confirmAction.bind(null, id, r.id)} style={{ display: 'inline' }}><button className="link">Bokför</button></form> · <form action={skipAction.bind(null, id, r.id)} style={{ display: 'inline' }}><button className="link">Hoppa över</button></form></td></tr>)}</tbody></table></>}

      <h2>Mallar</h2>
      {o.templates.map((tp) => <section key={tp.id} className="card stack vt-template" data-name={tp.name} style={{ marginBottom: '.75rem' }}>
        <div className="row" style={{ justifyContent: 'space-between' }}><strong>{tp.name}</strong><span className="small muted">{tp.description} · {tp.mode === 'fixed' ? 'fasta belopp' : 'procent av grundbelopp'}{!tp.active && ' · avslutad'}</span></div>
        <table className="small"><tbody>{tp.lines.map((l, i) => <tr key={i}><td>{l.account}</td><td className="num">{tp.mode === 'fixed' ? (l.amount > 0 ? kr(l.amount) : '') : (l.amount > 0 ? `${l.amount} %` : '')}</td><td className="num">{tp.mode === 'fixed' ? (l.amount < 0 ? kr(-l.amount) : '') : (l.amount < 0 ? `${-l.amount} %` : '')}</td></tr>)}</tbody></table>
        <form action={useAction.bind(null, id, tp.id)} className="row">
          <label>Datum<input type="date" name="date" defaultValue={t} /></label>
          {tp.mode === 'percent' && <label>Grundbelopp (kr)<input name="base_amount" inputMode="decimal" required /></label>}
          <div><button>Bokför nu</button></div>
        </form>
        <form action={updateAction.bind(null, id, tp.id)} className="row">
          <label>Upprepas<select name="frequency" defaultValue={tp.frequency}>{Object.entries(FREQ).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          <label>Nästa datum<input type="date" name="next_date" defaultValue={tp.next_date ?? ''} /></label>
          <label>Till och med<input type="date" name="end_date" defaultValue={tp.end_date ?? ''} /></label>
          {tp.mode === 'percent' && <label>Grundbelopp (kr)<input name="base_amount" inputMode="decimal" defaultValue={tp.base_amount ? String(tp.base_amount / 100) : ''} /></label>}
          <label className="small"><input type="checkbox" name="auto_book" defaultChecked={tp.auto_book} /> Bokför automatiskt</label>
          <div><button className="secondary">Spara schema</button></div>
        </form>
        <form action={removeAction.bind(null, id, tp.id)}><button className="link">Ta bort mallen</button></form>
      </section>)}
      {!o.templates.length && <p className="muted">Inga mallar ännu.</p>}

      <h2>Ny mall</h2>
      <form action={createAction.bind(null, id)} className="card stack">
        <div className="row">
          <label>Namn<input name="name" required maxLength={150} /></label>
          <label style={{ flex: '2 1 240px' }}>Verifikationstext<input name="description" required maxLength={300} /></label>
          <label>Belopp<select name="mode"><option value="fixed">Fasta belopp (kr)</option><option value="percent">Procent av grundbelopp</option></select></label>
        </div>
        <p className="small muted" style={{ margin: 0 }}>Debet som positivt belopp, kredit som negativt (t.ex. 5010 = 15000 och 1930 = -15000).</p>
        {[0, 1, 2, 3, 4, 5].map((i) => <div key={i} className="row"><label>Konto<input name={`account_${i}`} inputMode="numeric" style={{ width: '6rem' }} /></label><label>Belopp / procent<input name={`amount_${i}`} inputMode="decimal" style={{ width: '9rem' }} /></label></div>)}
        <div className="row">
          <label>Upprepas<select name="frequency">{Object.entries(FREQ).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          <label>Första datum<input type="date" name="next_date" /></label>
          <label>Till och med<input type="date" name="end_date" /></label>
          <label>Grundbelopp (kr, procentmall)<input name="base_amount" inputMode="decimal" /></label>
          <label className="small"><input type="checkbox" name="auto_book" /> Bokför automatiskt</label>
        </div>
        <div><button>Spara mall</button></div>
      </form>

      <h2>Historik</h2>
      <table className="small vt-history"><tbody>{o.runs.filter((r) => r.status !== 'pending').map((r) => <tr key={r.id} data-status={r.status}><td>{r.date}</td><td>{r.name}</td><td>{STATUS[r.status]}</td><td>{r.voucher_id && <Link href={`${b}/verifikationer/${r.voucher_id}`}>{r.label}</Link>}</td></tr>)}</tbody></table>
    </div>
  );
}
