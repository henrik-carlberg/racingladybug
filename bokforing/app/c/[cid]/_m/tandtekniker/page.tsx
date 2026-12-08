import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { overview } from '@/lib/services/dental-lab';
import { deliverAction, monthAction, orderAction, releaseAction, remakeAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function Tandtekniker({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const o = await overview(company.id);
  const id = company.id, t = today();
  return (
    <div style={{ maxWidth: 1300 }}>
      <h1>Tandtekniskt laboratorium</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Tandtekniska arbeten är undantagna från moms – även guld och legeringar som ingår i arbetet – och redovisas i ruta 42. Leveranserna faktureras kliniken en gång per månad.
        Vid leverans görs en garantiavsättning; omgörningar inom två år bekostas ur den och avsättningar där garantin gått ut löses upp. Ange bara klinikens referens, aldrig patientens personnummer.</p>
      <h2>Ny beställning</h2>
      <form action={orderAction.bind(null, id)} className="row dl-new">
        <input name="clinic" placeholder="Klinik" maxLength={200} required aria-label="Klinik" /><input name="ref" placeholder="Klinikens referens" maxLength={50} required aria-label="Referens" />
        <input name="work" placeholder="Arbete (t.ex. krona)" maxLength={200} required aria-label="Arbete" /><input name="price" placeholder="Pris" inputMode="decimal" required aria-label="Pris" style={{ maxWidth: '7rem' }} />
        <input name="alloy" placeholder="Guld/legering" inputMode="decimal" aria-label="Guld och legering" style={{ maxWidth: '7rem' }} /><label className="small">Utlovad <input type="date" name="promised_on" required aria-label="Utlovad leverans" /></label><button>Registrera</button>
      </form>
      <div className="row" style={{ gap: '1rem', marginTop: '1rem' }}>
        <form action={monthAction.bind(null, id)} className="row dl-month"><input type="month" name="month" defaultValue={t.slice(0, 7)} aria-label="Månad" /><button className="secondary">Fakturera månaden</button></form>
        <form action={releaseAction.bind(null, id)} className="row dl-release"><input type="hidden" name="date" value={t} /><span className="small">Garantiavsättning <strong className="dl-provision">{kr(o.provision)}</strong> kr</span>
          <button className="secondary" disabled={!o.expired}>Lös upp utgångna</button></form>
      </div>
      {o.unbilled.length > 0 && <p className="small dl-unbilled">Ej fakturerat: {o.unbilled.map((u) => `${u.clinic} ${u.month} (${u.n} st, ${kr(u.total)} kr)`).join(' · ')}</p>}
      {o.orders.length > 0 && <table><thead><tr><th>Klinik</th><th>Ref</th><th>Arbete</th><th className="num">Pris</th><th>Leverans</th><th>Garanti</th><th></th></tr></thead>
        <tbody>{o.orders.map((r) => <tr key={r.id} className="dl-row" data-ref={r.ref} data-remake={r.remake_of ? '1' : '0'}>
          <td>{r.clinic}</td><td>{r.ref}</td><td>{r.work}</td><td className="num">{kr(r.price + r.alloy)}</td>
          <td>{r.delivered_on ?? <>utlovad {r.promised_on}{r.late && <span className="bad dl-late"> Försenad</span>}</>}{r.statement_id && <span className="muted small"> fakturerad</span>}</td>
          <td className="small">{r.warrantyEnds ? `t.o.m. ${r.warrantyEnds}` : '–'}{r.provision > 0 && <span className="dl-left"> {kr(r.provision - r.used - r.released)} kr kvar</span>}</td>
          <td>{!r.delivered_on ? <form action={deliverAction.bind(null, id, r.id)} className="row dl-deliver"><input type="hidden" name="date" value={t} /><input name="pct" defaultValue="3" inputMode="numeric" aria-label="Garantiavsättning %" style={{ maxWidth: '3.5rem' }} />
              <button className="secondary">Levererad</button></form>
            : !r.remake_of && <form action={remakeAction.bind(null, id, r.id)} className="row dl-remake"><input type="hidden" name="date" value={t} /><input name="cost" placeholder="Kostnad" inputMode="decimal" required aria-label="Kostnad" style={{ maxWidth: '6rem' }} />
              <input type="date" name="promised_on" defaultValue={t} aria-label="Utlovad" /><button className="secondary">Gör om</button></form>}</td>
        </tr>)}</tbody></table>}
      {o.statements.length > 0 && <><h2>Månadsfakturor</h2><table><thead><tr><th>Månad</th><th>Klinik</th><th className="num">Belopp</th></tr></thead>
        <tbody>{o.statements.map((s) => <tr key={s.id} className="dl-stmt"><td>{s.month}</td><td>{s.clinic}</td><td className="num">{kr(s.total)}</td></tr>)}</tbody></table></>}
    </div>
  );
}
