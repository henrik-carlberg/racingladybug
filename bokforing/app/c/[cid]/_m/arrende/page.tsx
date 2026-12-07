import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { overview } from '@/lib/services/land-lease';
import { leaseAction, periodizeAction, yearAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function LandLease({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const o = await overview(company.id);
  const id = company.id;
  return (
    <div style={{ maxWidth: 1150 }}>
      <h1>Arrende och jakträtt</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Arrende av mark är en momsfri upplåtelse av fastighet, medan upplåtelse av jakträtt är momspliktig med 25 %. Årsavgiften kan räknas upp med ett index (till exempel KPI) från avtalets basindex.
        Betalas avgiften innan avtalsåret börjar bokförs den som förskott och periodiseras när året börjar. Jordbruksarrende ska sägas upp senast ett år innan arrendetiden går ut.</p>
      <table className="small"><thead><tr><th>Avtal</th><th>Typ</th><th className="num">Årsavgift</th><th>Avtalstid</th><th>Uppsägning senast</th><th>Bokföring</th></tr></thead>
        <tbody>{o.leases.map((l) => <tr key={l.id} className="ll-row" data-name={l.counterparty} data-notice={l.noticeSoon ? '1' : '0'}>
          <td>{l.counterparty}{l.description ? <div className="muted">{l.description}</div> : null}</td><td>{l.dirLabel}<div className="muted">{l.label}</div></td>
          <td className="num">{kr(l.annual_fee)}{l.index_base ? <div className="muted">basindex {String(l.index_base).replace('.', ',')}</div> : null}</td>
          <td>{l.start_on} – {l.end_on}</td><td className={l.noticeSoon ? 'bad ll-notice' : ''}>{l.deadline}</td>
          <td>{l.booked.map((b) => <div key={b.year} className="small ll-year" data-year={b.year}>{b.voucher_id ? <a href={`/c/${id}/verifikationer/${b.voucher_id}`}>{b.year}</a> : b.year}: {kr(b.net)} kr{b.vat ? ` + moms ${kr(b.vat)}` : ''}{b.prepaid ? (b.periodized_voucher_id ? ' (förskott, periodiserat)' : ' (förskott)') : ''}</div>)}
            {l.toPeriodize.map((y) => <form key={y} action={periodizeAction.bind(null, id, l.id, y)} className="row"><input type="date" name="date" defaultValue={`${y}-01-01` > today() ? `${y}-01-01` : today()} aria-label="Datum" /><button className="secondary">Periodisera förskott {y}</button></form>)}
            {l.nextYear && <form action={yearAction.bind(null, id, l.id)} className="row">
              <input name="year" defaultValue={l.nextYear} inputMode="numeric" aria-label="År" style={{ maxWidth: '4.5rem' }} />
              {l.index_base ? <input name="index_value" inputMode="decimal" placeholder="Index" aria-label="Index" style={{ maxWidth: '5rem' }} /> : null}
              <input type="date" name="paid_on" defaultValue={today()} aria-label="Betalt" />
              <input name="bank_account" defaultValue="1930" inputMode="numeric" aria-label="Bankkonto" style={{ maxWidth: '4.5rem' }} />
              <button className="secondary">Bokför år</button></form>}</td></tr>)}
          {!o.leases.length && <tr><td colSpan={6} className="muted">Inga avtal.</td></tr>}</tbody></table>
      <h2>Nytt avtal</h2>
      <form action={leaseAction.bind(null, id)} className="card">
        <div className="row">
          <label>Riktning<select name="direction"><option value="out">Utarrenderat (vi får betalt)</option><option value="in">Inarrenderat (vi betalar)</option></select></label>
          <label>Typ<select name="kind"><option value="farm">Jordbruksarrende</option><option value="hunting">Jakträtt</option><option value="other">Annat arrende</option></select></label>
          <label>Motpart<input name="counterparty" maxLength={200} required /></label>
          <label>Beskrivning<input name="description" maxLength={500} placeholder="Skifte, fastighetsbeteckning" /></label>
        </div>
        <div className="row">
          <label>Årsavgift (kr)<input name="annual_fee" inputMode="decimal" required /></label>
          <label>Basindex<input name="index_base" inputMode="decimal" placeholder="Valfritt" style={{ maxWidth: '6rem' }} /></label>
          <label>Från<input type="date" name="start_on" required /></label>
          <label>Till<input type="date" name="end_on" required /></label>
        </div>
        <button>Lägg till</button>
      </form>
    </div>
  );
}
