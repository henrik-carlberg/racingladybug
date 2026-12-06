import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { overview } from '@/lib/services/pet-boarding';
import { bookAction, cancelAction, cardAction, checkInAction, checkOutAction, invoiceAction, petAction, useAction, vaccAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function Djurpension({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const o = await overview(company.id);
  const id = company.id, t = today();
  const bank = <input name="bank_account" defaultValue="1930" inputMode="numeric" aria-label="Bankkonto" style={{ maxWidth: '5rem' }} />;
  return (
    <div style={{ maxWidth: 1250 }}>
      <h1>Hundpensionat och djurdagis</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Djurpensionat och hunddagis har 25 % moms. Pension betalas vid hämtning. Klippkort för dagis är förskott som intäktsförs per dag, och månadsabonnemang faktureras i efterskott.
        Djuret måste ha giltigt vaccinationsintyg för hela vistelsen för att få checka in.</p>
      <div className="row small"><span>Förskott klippkort <b className="dp-deferred">{kr(o.cardDeferred)}</b> kr</span></div>
      <h2>Vistelser</h2>
      <table className="small"><thead><tr><th>Djur</th><th>Period</th><th className="num">Per natt</th><th></th></tr></thead>
        <tbody>{o.stays.map((s) => <tr key={s.id} className="dp-stay" data-name={s.name} data-missing={s.missingVacc ? '1' : '0'}>
          <td>{s.name} <span className="muted">({s.owner})</span></td><td>{s.arrive} – {s.depart} ({s.nights} n)</td><td className="num">{kr(s.nightly)}</td>
          <td>{s.checked_out_on ? <span className="good">Hämtad {s.checked_out_on}</span> : s.cancelled_on ? <span className="muted">Avbokad</span> : <div className="row">
            {!s.vaccOk && <span className="bad">Vaccinationsintyg saknas</span>}
            {!s.checked_in_on ? <><form action={checkInAction.bind(null, id, s.id)}><input type="hidden" name="date" value={t} /><button className="secondary">Checka in</button></form>
              <form action={cancelAction.bind(null, id, s.id)}><button className="secondary">Avboka</button></form></> :
              <form action={checkOutAction.bind(null, id, s.id)} className="row"><span>Incheckad {s.checked_in_on}</span><input type="hidden" name="date" value={t} />{bank}<button className="secondary">Hämtad och betald</button></form>}
          </div>}</td></tr>)}
          {!o.stays.length && <tr><td colSpan={4} className="muted">Inga vistelser.</td></tr>}</tbody></table>
      <h2>Djur</h2>
      {o.pets.map((p) => <section key={p.id} className="dp-pet" data-name={p.name}>
        <h3>{p.name} <span className="muted small">{p.owner} · vaccinerad till <span className="dp-vacc">{p.vaccinated_until ?? '–'}</span>{p.monthly ? ` · abonnemang ${kr(p.monthly)} kr/mån` : ''}</span></h3>
        <div className="row small">
          <form action={vaccAction.bind(null, id, p.id)} className="row dp-vaccform"><input type="date" name="vaccinated_until" required aria-label="Vaccinerad till" /><button className="secondary">Uppdatera intyg</button></form>
          <form action={bookAction.bind(null, id, p.id)} className="row dp-book"><input type="date" name="arrive" required aria-label="Ankomst" /><input type="date" name="depart" required aria-label="Hämtning" />
            <input name="nightly" placeholder="Per natt inkl. moms" inputMode="decimal" required aria-label="Pris per natt" style={{ maxWidth: '8rem' }} /><button className="secondary">Boka pension</button></form>
          <form action={cardAction.bind(null, id, p.id)} className="row dp-card"><input name="days" defaultValue="10" inputMode="numeric" aria-label="Antal dagar" style={{ maxWidth: '4rem' }} />
            <input name="gross" placeholder="Pris inkl. moms" inputMode="decimal" required aria-label="Pris" style={{ maxWidth: '7rem' }} /><input type="hidden" name="date" value={t} />{bank}<button className="secondary">Sälj klippkort</button></form>
          {p.monthly ? (p.prevInvoiced ? <span className="good">{p.prev} fakturerad</span> : <form action={invoiceAction.bind(null, id, p.id)}><input type="hidden" name="period" value={p.prev} /><button className="secondary">Fakturera {p.prev}</button></form>) : null}
        </div>
        {p.cards.map((c) => <div key={c.id} className="row small dp-cardrow"><span>Klippkort {c.sold_on}: <span className="dp-used">{c.used}</span> av {c.days} dagar</span>
          {c.used < c.days && <form action={useAction.bind(null, id, c.id)}><input type="hidden" name="date" value={t} /><button className="secondary">Registrera dag</button></form>}</div>)}
      </section>)}
      {!o.pets.length && <p className="muted">Inga djur.</p>}
      <form action={petAction.bind(null, id)} className="row dp-new">
        <input name="name" placeholder="Djurets namn" maxLength={100} required aria-label="Djurets namn" />
        <input name="owner" placeholder="Ägare" maxLength={200} required aria-label="Ägare" />
        <label className="row small">Vaccinerad till <input type="date" name="vaccinated_until" aria-label="Vaccinerad till" /></label>
        <input name="monthly" placeholder="Abonnemang/mån exkl. moms" inputMode="decimal" aria-label="Månadsabonnemang" />
        <button className="secondary">Lägg till djur</button>
      </form>
    </div>
  );
}
