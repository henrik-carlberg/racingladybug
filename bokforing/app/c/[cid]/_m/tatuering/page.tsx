import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { addDays, kr, today } from '@/lib/format';
import { overview } from '@/lib/services/tattoo';
import { DEPOSIT_STALE_DAYS } from '@/lib/tattoo';
import { QUESTIONS, RISK_LABELS } from '@/lib/chair-rental';
import { bookAction, chargeAction, completeAction, guestAction, noShowAction, saleAction } from './actions';

export const dynamic = 'force-dynamic';
const STATUS = { booked: 'Bokad', done: 'Genomförd', noshow: 'Uteblev' } as const;

export default async function Tatuering({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const o = await overview(company.id);
  const id = company.id, t = today();
  const bank = <input name="bank_account" defaultValue="1930" inputMode="numeric" aria-label="Bankkonto" style={{ maxWidth: '5rem' }} />;
  return (
    <div style={{ maxWidth: 1250 }}>
      <h1>Tatueringsstudio</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Handpenningen är förskott för en bestämd session och momsas (25 %) när den betalas. Uteblir kunden behålls handpenningen som intäkt – momsen är redan redovisad.
        Handpenningar äldre än {DEPOSIT_STALE_DAYS} dagar utan session markeras. Gästartister som hyr stol bedöms med samma frågor som i hyrstolsmodulen.</p>
      <h2>Bokningar</h2>
      <form action={bookAction.bind(null, id)} className="row tt-book">
        <input name="customer" placeholder="Kund" maxLength={200} required aria-label="Kund" /><input name="artist" placeholder="Tatuerare" maxLength={100} aria-label="Tatuerare" />
        <input type="date" name="session_on" defaultValue={addDays(t, 14)} aria-label="Sessionsdag" /><input name="deposit" placeholder="Handpenning inkl. moms (kr)" inputMode="decimal" aria-label="Handpenning" />
        <input type="date" name="paid_on" defaultValue={t} aria-label="Betald" />{bank}<button>Boka</button>
      </form>
      <p className="small">Mottagna handpenningar för kommande sessioner: <strong className="tt-held">{kr(o.held)}</strong> kr</p>
      <table className="small"><thead><tr><th>Session</th><th>Kund</th><th>Tatuerare</th><th className="num">Handpenning</th><th>Status</th><th></th></tr></thead>
        <tbody>{o.bookings.map((b) => <tr key={b.id} className="tt-row" data-customer={b.customer}><td>{b.session_on}</td><td>{b.customer}</td><td>{b.artist}</td>
          <td className="num">{kr(b.deposit)}{b.stale && <span className="bad tt-stale"> Äldre än {DEPOSIT_STALE_DAYS} dagar</span>}</td><td>{STATUS[b.status]}{b.price != null && ` · ${kr(b.price)} kr`}</td>
          <td>{b.status === 'booked' && <><form action={completeAction.bind(null, id, b.id)} className="row tt-done"><input name="price" placeholder="Pris inkl. moms" inputMode="decimal" aria-label="Pris" style={{ maxWidth: '8rem' }} />{bank}
            <input type="hidden" name="date" value={t} /><button className="secondary">Genomförd</button></form>
            <form action={noShowAction.bind(null, id, b.id)} className="tt-noshow"><input type="hidden" name="date" value={t} /><button className="secondary">Uteblev</button></form></>}</td></tr>)}</tbody></table>
      <h2>Eftervårdsprodukter</h2>
      <form action={saleAction.bind(null, id)} className="row tt-sale">
        <input name="description" placeholder="Produkt" maxLength={200} required aria-label="Produkt" /><input name="gross" placeholder="Belopp inkl. moms (kr)" inputMode="decimal" required aria-label="Belopp" />
        <input type="date" name="day" defaultValue={t} aria-label="Datum" />{bank}<button className="secondary">Bokför försäljning</button>
      </form>
      <table className="small"><tbody>{o.sales.map((s) => <tr key={s.id}><td>{s.day}</td><td>{s.description}</td><td className="num">{kr(s.gross)}</td><td className="num muted">moms {kr(s.vat)}</td></tr>)}</tbody></table>
      <h2>Gästartister</h2>
      <form action={guestAction.bind(null, id)} className="tt-guest">
        <div className="row"><input name="name" placeholder="Namn" maxLength={200} required aria-label="Namn" /><input name="orgnr" placeholder="Org.nr/personnr (10 siffror)" maxLength={20} required aria-label="Organisationsnummer" />
          <input name="monthly_rent" placeholder="Stolhyra/mån exkl. moms" inputMode="decimal" required aria-label="Stolhyra" /><input type="date" name="start_on" defaultValue={t} aria-label="Från" /></div>
        <div className="row small">{QUESTIONS.map((q) => <label key={q.key}><input type="checkbox" name={q.key} /> {q.label}</label>)}</div>
        <button className="secondary">Lägg till gästartist</button>
      </form>
      <table className="small"><thead><tr><th>Namn</th><th className="num">Stolhyra</th><th>Period</th><th>Risk för anställning</th><th>Debiterat</th></tr></thead>
        <tbody>{o.guests.map((g) => <tr key={g.id} className="tt-g" data-name={g.name}><td>{g.name} <span className="muted">{g.orgnr}</span></td><td className="num">{kr(g.monthly_rent)}</td><td>{g.start_on}–{g.end_on ?? ''}</td>
          <td className={g.risk === 'high' ? 'bad' : g.risk === 'medium' ? 'warn' : ''}>{RISK_LABELS[g.risk]}</td><td>{g.charged.slice(0, 3).join(', ')}</td></tr>)}</tbody></table>
      <form action={chargeAction.bind(null, id)} className="row tt-charge"><input name="period" defaultValue={o.period} aria-label="Månad" style={{ maxWidth: '7rem' }} /><input type="hidden" name="date" value={t} /><button className="secondary">Debitera stolhyra</button></form>
    </div>
  );
}
