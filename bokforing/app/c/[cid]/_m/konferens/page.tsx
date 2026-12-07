import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { addDays, kr, today } from '@/lib/format';
import { overview } from '@/lib/services/conference';
import { CANCEL_PCT } from '@/lib/conference';
import { bookAction, countAction, depositAction, invoiceAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function Konferens({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const o = await overview(company.id);
  const id = company.id, t = today();
  return (
    <div style={{ maxWidth: 1250 }}>
      <h1>Konferensanläggning</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Paketpriset per deltagare fördelas på logi (12 % moms) och konferens (25 % moms) efter delarnas listpriser, och handpenningen fördelas på samma sätt när den betalas.
        Rum som släpps efter släppdatumet debiteras med {CANCEL_PCT} % av paketpriset som avbokningsavgift (25 % moms). Block förbi släppdatumet utan slutligt antal markeras.</p>
      <h2>Ny bokning</h2>
      <form action={bookAction.bind(null, id)} className="row cf-new">
        <input name="customer" placeholder="Kund" maxLength={200} required aria-label="Kund" />
        <input type="date" name="arrival" defaultValue={addDays(t, 30)} aria-label="Ankomst" /><input name="rooms" placeholder="Rum i blocket" inputMode="numeric" required aria-label="Rum" style={{ maxWidth: '7rem' }} />
        <input type="date" name="release_on" defaultValue={addDays(t, 14)} aria-label="Släppdatum" />
        <input name="package_gross" placeholder="Paketpris/deltagare inkl. moms" inputMode="decimal" required aria-label="Paketpris" />
        <input name="lodging_net" placeholder="Listpris logi exkl. moms" inputMode="decimal" aria-label="Listpris logi" /><input name="conf_net" placeholder="Listpris konferens exkl. moms" inputMode="decimal" aria-label="Listpris konferens" />
        <button>Spara bokning</button>
      </form>
      {o.bookings.map((b) => <div key={b.id} className="card cf-b" data-customer={b.customer} style={{ marginBottom: '1rem' }}>
        <h3>{b.customer} <span className="muted small">ankomst {b.arrival} · {b.rooms} rum · släpps {b.release_on} · {kr(b.package_gross)} kr/deltagare</span></h3>
        <p className="small">Handpenning {b.deposit_paid_on ? `${kr(b.deposit)} kr (${b.deposit_paid_on})` : 'ej betald'} · slutligt antal {b.final_guests ?? '–'}{b.fee ? ` · avbokningsavgift ${kr(b.fee)} kr` : ''}
          {b.overdue && <span className="bad cf-overdue"> Släppdatumet har passerat utan slutligt antal</span>}</p>
        {b.invoiced_on ? <p className="good small">Fakturerad {b.invoiced_on} · {kr(b.total ?? 0)} kr</p> : <div className="row">
          {!b.deposit_paid_on && <form action={depositAction.bind(null, id, b.id)} className="row cf-deposit"><input name="deposit" placeholder="Handpenning inkl. moms" inputMode="decimal" aria-label="Handpenning" />
            <input name="bank_account" defaultValue="1930" inputMode="numeric" aria-label="Bankkonto" style={{ maxWidth: '5rem' }} /><input type="hidden" name="date" value={t} /><button className="secondary">Handpenning betald</button></form>}
          {b.final_guests == null ? <form action={countAction.bind(null, id, b.id)} className="row cf-count"><input name="final_guests" placeholder="Slutligt antal" inputMode="numeric" aria-label="Slutligt antal" style={{ maxWidth: '7rem' }} />
            <input type="hidden" name="date" value={t} /><button className="secondary">Spara antal</button></form> :
            <form action={invoiceAction.bind(null, id, b.id)} className="row cf-invoice"><input name="food" placeholder="Extra mat inkl. moms" inputMode="decimal" aria-label="Mat" /><input name="drinks" placeholder="Dryck inkl. moms" inputMode="decimal" aria-label="Dryck" />
              <input type="hidden" name="date" value={t} /><button>Fakturera</button></form>}
        </div>}
      </div>)}
      {!o.bookings.length && <p className="muted">Inga bokningar.</p>}
    </div>
  );
}
