import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { overview } from '@/lib/services/towing';
import { STORAGE_DAYS } from '@/lib/towing';
import { jobAction, paidAction, releaseAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function Bargning({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const o = await overview(company.id);
  const id = company.id, t = today();
  return (
    <div style={{ maxWidth: 1250 }}>
      <h1>Bärgning</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Bärgning debiteras per kilometer och timme med 25 % moms. I assistansärenden betalar fordonsägaren självrisken och försäkrings- eller assistansbolaget resten, som bokas som en egen fordran.
        Fordon som ställs upp debiteras per dygn när de hämtas ut – fordon som stått mer än {STORAGE_DAYS} dygn markeras.</p>
      <h2>Ny bärgning</h2>
      <form action={jobAction.bind(null, id)} className="row tw-new">
        <input name="regno" placeholder="Reg.nr" maxLength={20} required aria-label="Registreringsnummer" style={{ maxWidth: '7rem' }} /><input name="owner" placeholder="Fordonsägare" maxLength={200} required aria-label="Fordonsägare" />
        <input name="km" placeholder="Km" inputMode="decimal" aria-label="Kilometer" style={{ maxWidth: '5rem' }} /><input name="km_rate" placeholder="Pris per km" inputMode="decimal" aria-label="Pris per km" style={{ maxWidth: '7rem' }} />
        <input name="hours" placeholder="Timmar" inputMode="decimal" aria-label="Timmar" style={{ maxWidth: '5rem' }} /><input name="hour_rate" placeholder="Timpris" inputMode="decimal" aria-label="Timpris" style={{ maxWidth: '7rem' }} />
        <input name="insurer" placeholder="Försäkrings-/assistansbolag" maxLength={200} aria-label="Bolag" /><input name="excess" placeholder="Självrisk inkl. moms" inputMode="decimal" aria-label="Självrisk" />
        <label className="small"><input type="checkbox" name="stored" /> Ställs upp</label><input name="storage_rate" placeholder="Dygnspris inkl. moms" inputMode="decimal" aria-label="Dygnspris" />
        <input type="date" name="day" defaultValue={t} aria-label="Datum" /><button>Fakturera</button>
      </form>
      {o.jobs.length > 0 && <table><thead><tr><th>Datum</th><th>Fordon</th><th className="num">Totalt</th><th className="num">Ägaren</th><th>Bolag</th><th>Uppställning</th></tr></thead>
        <tbody>{o.jobs.map((j) => <tr key={j.id} className="tw-row" data-regno={j.regno}>
          <td>{j.day}</td><td>{j.regno} <span className="muted small">{j.owner}</span></td><td className="num">{kr(j.gross)}</td><td className="num tw-customer">{kr(j.customer_due)}</td>
          <td>{j.insurer ? <>{j.insurer}: <span className="tw-due">{kr(j.insurer_due)}</span>{j.insurer_paid_on ? <span className="good small"> betald {j.insurer_paid_on}</span> : j.open &&
            <form action={paidAction.bind(null, id, j.id)} className="row tw-paid"><input name="bank_account" defaultValue="1930" inputMode="numeric" aria-label="Bankkonto" style={{ maxWidth: '5rem' }} />
              <input type="hidden" name="date" value={t} /><button className="secondary">Bolaget betalt</button></form>}</> : '–'}</td>
          <td>{j.onSite ? <><span className="tw-days">{j.days} dygn ({kr(j.accrued)} kr)</span>{j.long && <span className="bad tw-long"> Länge</span>}
            <form action={releaseAction.bind(null, id, j.id)} className="row tw-release"><input name="bank_account" defaultValue="1930" inputMode="numeric" aria-label="Bankkonto" style={{ maxWidth: '5rem' }} />
              <input type="hidden" name="date" value={t} /><button className="secondary">Uthämtad</button></form></> : j.released_on ? <span className="small">uthämtad {j.released_on}, {kr(j.storage_gross)} kr</span> : '–'}</td>
        </tr>)}</tbody></table>}
      {!o.jobs.length && <p className="muted">Inga bärgningar.</p>}
    </div>
  );
}
