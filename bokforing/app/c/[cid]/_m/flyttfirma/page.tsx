import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { overview } from '@/lib/services/moving';
import { LATE_DAYS, RUT_PCT } from '@/lib/moving';
import { damageAction, endStorageAction, invoiceAction, jobAction, settleAction, storageAction, storageInvoiceAction, storagePaidAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function Flyttfirma({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const o = await overview(company.id);
  const id = company.id, t = today();
  const bank = <input name="bank_account" defaultValue="1930" inputMode="numeric" aria-label="Bankkonto" style={{ maxWidth: '5rem' }} />;
  return (
    <div style={{ maxWidth: 1250 }}>
      <h1>Flyttfirma</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Flytt åt privatpersoner ger RUT-avdrag med {RUT_PCT} % av arbetskostnaden. Packmaterial och resor ingår inte i underlaget, och köparens gemensamma tak för ROT och RUT
        räknas över alla moduler. Magasinering faktureras månadsvis med 25 % moms och obetalda fakturor markeras efter {LATE_DAYS} dagar. Flyttskador avsätts direkt och regleras mot försäkringen.</p>
      <h2>Nytt flyttuppdrag</h2>
      <form action={jobAction.bind(null, id)} className="row mv-new">
        <input name="customer" placeholder="Kund" maxLength={200} required aria-label="Kund" />
        <select name="kind" defaultValue="private" aria-label="Kundtyp"><option value="private">Privatperson (RUT)</option><option value="business">Företag</option></select>
        <input name="pnr" placeholder="Köparens personnummer (RUT)" maxLength={15} aria-label="Personnummer" autoComplete="off" />
        <select name="pricing" defaultValue="fixed" aria-label="Prissättning"><option value="fixed">Fast pris</option><option value="hourly">Löpande räkning</option></select>
        <input name="fixed" placeholder="Fast pris arbete exkl. moms (kr)" inputMode="decimal" aria-label="Fast pris" />
        <input name="hours" placeholder="Mantimmar" inputMode="decimal" aria-label="Timmar" style={{ maxWidth: '6rem' }} />
        <input name="rate" placeholder="Timpris exkl. moms" inputMode="decimal" aria-label="Timpris" style={{ maxWidth: '8rem' }} />
        <input name="material" placeholder="Packmaterial exkl. moms" inputMode="decimal" aria-label="Packmaterial" />
        <input name="travel" placeholder="Resa exkl. moms" inputMode="decimal" aria-label="Resa" />
        <input type="date" name="move_date" defaultValue={t} aria-label="Flyttdag" />
        <button>Spara uppdrag</button>
      </form>
      <table className="small"><thead><tr><th>Nr</th><th>Kund</th><th>Flyttdag</th><th>Pris</th><th className="num">Arbete</th><th className="num">Material</th><th className="num">Resa</th><th className="num">RUT</th><th></th></tr></thead>
        <tbody>{o.jobs.map((j) => <tr key={j.id} className="mv-job" data-customer={j.customer}><td>{j.id}</td><td>{j.customer}{j.pnr && <span className="muted"> · {j.pnr}</span>}</td><td>{j.move_date}</td>
          <td>{j.pricing === 'fixed' ? 'Fast' : `${String(j.hours).replace('.', ',')} tim × ${kr(j.rate)}`}</td><td className="num">{kr(j.labour)}</td><td className="num">{kr(j.material)}</td><td className="num">{kr(j.travel)}</td>
          <td className="num mv-rut">{j.invoiced_on ? kr(j.rut) : ''}</td>
          <td>{j.invoiced_on ? <span className="good">Fakturerad {j.invoiced_on}</span> : <form action={invoiceAction.bind(null, id, j.id)} className="mv-invoice"><input type="hidden" name="date" value={t} /><button className="secondary">Fakturera</button></form>}</td></tr>)}</tbody></table>
      {!o.jobs.length && <p className="muted">Inga flyttuppdrag.</p>}

      <h2>Magasinering</h2>
      <form action={storageAction.bind(null, id)} className="row mv-storage">
        <input name="customer" placeholder="Kund" maxLength={200} required aria-label="Kund" /><input name="unit" placeholder="Förråd" maxLength={50} aria-label="Förråd" style={{ maxWidth: '7rem' }} />
        <input name="monthly" placeholder="Månadshyra inkl. moms (kr)" inputMode="decimal" required aria-label="Månadshyra" /><input type="date" name="start_on" defaultValue={t} aria-label="Start" />
        <button className="secondary">Lägg till förråd</button>
      </form>
      <table className="small"><thead><tr><th>Kund</th><th>Förråd</th><th className="num">Per månad</th><th>Start</th><th>Slut</th></tr></thead>
        <tbody>{o.storage.map((s) => <tr key={s.id}><td>{s.customer}</td><td>{s.unit}</td><td className="num">{kr(s.monthly)}</td><td>{s.start_on}</td>
          <td>{s.end_on ?? <form action={endStorageAction.bind(null, id, s.id)} className="row"><input type="date" name="end_on" defaultValue={t} aria-label="Slutdatum" /><button className="secondary">Avsluta</button></form>}</td></tr>)}</tbody></table>
      <form action={storageInvoiceAction.bind(null, id)} className="row mv-period">
        <input name="period" defaultValue={o.period} aria-label="Månad" style={{ maxWidth: '7rem' }} /><input type="hidden" name="date" value={t} /><button>Fakturera magasinering</button>
      </form>
      <table className="small"><thead><tr><th>Månad</th><th>Kund</th><th className="num">Belopp</th><th>Förfaller</th><th></th></tr></thead>
        <tbody>{o.invoices.map((i) => <tr key={i.id} className="mv-sinv" data-customer={i.customer}><td>{i.period}</td><td>{i.customer}</td><td className="num">{kr(i.gross)}</td><td>{i.due_on}{i.overdue && <span className="bad"> Obetald</span>}</td>
          <td>{i.paid_on ? <span className="good">Betald {i.paid_on}</span> : <form action={storagePaidAction.bind(null, id, i.id)} className="row"><input type="hidden" name="date" value={t} />{bank}<button className="secondary">Betald</button></form>}</td></tr>)}</tbody></table>

      <h2>Flyttskador</h2>
      <form action={damageAction.bind(null, id)} className="row mv-damage">
        <input name="description" placeholder="Skada" maxLength={300} required aria-label="Skada" />
        <select name="job_id" defaultValue="" aria-label="Uppdrag"><option value="">– Uppdrag –</option>{o.jobs.map((j) => <option key={j.id} value={j.id}>{j.id}: {j.customer}</option>)}</select>
        <input name="reserve" placeholder="Beräknad ersättning (kr)" inputMode="decimal" required aria-label="Avsättning" /><input type="date" name="day" defaultValue={t} aria-label="Datum" />
        <button className="secondary">Avsätt</button>
      </form>
      <table className="small"><thead><tr><th>Datum</th><th>Skada</th><th className="num">Avsatt</th><th></th></tr></thead>
        <tbody>{o.damages.map((x) => <tr key={x.id} className="mv-dmg"><td>{x.day}</td><td>{x.description}</td><td className="num">{kr(x.reserve)}</td>
          <td>{x.settled_on ? <span className="good">Reglerad {x.settled_on}: utbetalt {kr(x.paid ?? 0)}, försäkring {kr(x.insurance ?? 0)}</span> :
            <form action={settleAction.bind(null, id, x.id)} className="row mv-settle"><input name="paid" placeholder="Ersättning till kund" inputMode="decimal" aria-label="Ersättning till kund" />
              <input name="insurance" placeholder="Från försäkringen" inputMode="decimal" aria-label="Från försäkringen" />{bank}<input type="hidden" name="date" value={t} /><button className="secondary">Reglera</button></form>}</td></tr>)}</tbody></table>
    </div>
  );
}
