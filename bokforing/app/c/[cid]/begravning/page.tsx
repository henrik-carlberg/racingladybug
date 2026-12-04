import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { overview } from '@/lib/services/funerals';
import { advanceAction, closeAction, itemAction, openAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function Funerals({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const list = await overview(company.id);
  const id = company.id;
  return (
    <div style={{ maxWidth: 1150 }}>
      <h1>Begravningsbyrå</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Avgifter som byrån betalar i dödsboets namn – kyrkogårdsförvaltningen, krematoriet, dödsannonsen, tryck – är utlägg. De vidarefaktureras utan moms och påverkar inte resultatet; de bokförs som fordran på dödsboet direkt när de betalas.
        Byråns egna tjänster och varor (arvode, kista, urna, transporter) har 25 % moms och faktureras i slutfakturan, där förskott från dödsboet räknas av.</p>
      <h2>Nytt uppdrag</h2>
      <form action={openAction.bind(null, id)} className="row">
        <input name="estate" placeholder="Dödsbo efter …" maxLength={200} required aria-label="Dödsbo" />
        <input name="contact" placeholder="Kontaktperson" maxLength={200} aria-label="Kontaktperson" />
        <input type="date" name="opened_on" defaultValue={today()} required aria-label="Datum" />
        <button className="secondary">Lägg upp uppdrag</button>
      </form>
      {list.map((f) => <section key={f.id} className="card bg-funeral" data-estate={f.estate} data-stale={f.stale ? '1' : '0'}>
        <h2>{f.estate} <span className="small muted">från {f.opened_on}{f.contact ? ` · ${f.contact}` : ''}</span></h2>
        {f.stale ? <p className="small bad">Uppdraget har varit öppet i mer än 60 dagar – dags för slutfaktura?</p> : null}
        <table className="small"><thead><tr><th>Datum</th><th>Post</th><th>Typ</th><th className="num">Belopp</th></tr></thead>
          <tbody>{f.items.map((i) => <tr key={i.id} className="bg-item" data-description={i.description} data-warn={i.misclassified ? '1' : '0'}>
            <td>{i.voucher_id ? <a href={`/c/${id}/verifikationer/${i.voucher_id}`}>{i.added_on}</a> : i.added_on}</td>
            <td>{i.description}{i.misclassified ? <div className="bad">Kontrollera klassningen – ser ut som {i.kind === 'service' ? 'ett utlägg' : 'en egen tjänst'}</div> : null}</td><td>{i.label}</td><td className="num">{kr(i.amount)}</td></tr>)}
            {!f.items.length && <tr><td colSpan={4} className="muted">Inga poster.</td></tr>}</tbody></table>
        <p className="small">Tjänster <b className="bg-services">{kr(f.services)}</b> kr · utlägg <b className="bg-outlays">{kr(f.outlays)}</b> kr · förskott <b className="bg-advance">{kr(f.advance)}</b> kr · att betala <b className="bg-due">{kr(f.due)}</b> kr</p>
        {f.closed_on ? <p className="small good bg-closed">Slutfakturerat {f.final_voucher_id ? <a href={`/c/${id}/verifikationer/${f.final_voucher_id}`}>{f.closed_on}</a> : f.closed_on}</p> : <>
          <form action={itemAction.bind(null, id, f.id)} className="row bg-add">
            <select name="kind" aria-label="Typ"><option value="service">Egen tjänst eller vara (25 % moms)</option><option value="outlay">Utlägg för dödsboet (utan moms)</option></select>
            <input name="description" placeholder="Beskrivning" maxLength={200} required aria-label="Beskrivning" />
            <input name="amount" placeholder="Belopp (kr)" inputMode="decimal" required aria-label="Belopp" style={{ maxWidth: '7rem' }} />
            <input type="date" name="added_on" defaultValue={today()} aria-label="Datum" />
            <input name="bank_account" defaultValue="1930" inputMode="numeric" aria-label="Bankkonto" title="Betalkonto för utlägg" style={{ maxWidth: '5rem' }} />
            <button className="secondary">Lägg till post</button>
          </form>
          <div className="row">
            <form action={advanceAction.bind(null, id, f.id)} className="row bg-adv">
              <input name="amount" placeholder="Förskott (kr)" inputMode="decimal" required aria-label="Förskott" style={{ maxWidth: '7rem' }} />
              <input type="date" name="paid_on" defaultValue={today()} aria-label="Datum" />
              <input name="bank_account" defaultValue="1930" inputMode="numeric" aria-label="Bankkonto" style={{ maxWidth: '5rem' }} />
              <button className="secondary">Bokför förskott</button>
            </form>
            <form action={closeAction.bind(null, id, f.id)} className="row bg-close">
              <input type="date" name="date" defaultValue={today()} aria-label="Fakturadatum" />
              <button>Slutfakturera</button>
            </form>
          </div></>}
      </section>)}
    </div>
  );
}
