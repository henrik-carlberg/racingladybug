import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { overview } from '@/lib/services/riding';
import { LATE_DAYS } from '@/lib/riding';
import { checkoutAction, enrollAction, enrollPaidAction, extraAction, feedAction, horseAction, liveryAction, liveryPaidAction, recognizeAction, termAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function Ridskola({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const o = await overview(company.id);
  const id = company.id, t = today();
  const bank = <input name="bank_account" defaultValue="1930" inputMode="numeric" aria-label="Bankkonto" style={{ maxWidth: '5rem' }} />;
  return (
    <div style={{ maxWidth: 1250 }}>
      <h1>Ridskola och stall</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Ridlektioner är idrottstjänst med 6 % moms; terminsavgiften faktureras i förskott och fördelas över terminens månader. Inackordering och tillägg som hovslagare och
        täckesbyten har 25 % moms. Obetald inackordering efter {LATE_DAYS} dagar och hästar som står kvar efter avtalets slut markeras.</p>
      <h2>Terminer</h2>
      <form action={termAction.bind(null, id)} className="row rs-term">
        <input name="name" placeholder="Termin" maxLength={100} required aria-label="Termin" />
        <input type="date" name="starts" required aria-label="Start" /><input type="date" name="ends" required aria-label="Slut" />
        <button>Ny termin</button>
      </form>
      {o.terms.map((tm) => <div key={tm.id} className="card rs-termcard" data-term={tm.name} style={{ marginBottom: '1rem' }}>
        <h3>{tm.name} <span className="muted small">{tm.starts} – {tm.ends}</span></h3>
        <p className="small">Avgifter exkl. moms {kr(tm.net)} · intäktsfört {kr(tm.done)} · kvar <span className="rs-left">{kr(tm.remaining)}</span> kr{' '}
          {tm.due ? <form action={recognizeAction.bind(null, id, tm.id)} style={{ display: 'inline' }}><button className="secondary">Intäktsför {tm.next} {kr(tm.amount)} kr</button></form>
            : tm.next ? <span className="muted">Nästa: {tm.next}</span> : <span className="good">Terminen klar</span>}</p>
        <form action={enrollAction.bind(null, id, tm.id)} className="row rs-enroll">
          <input name="rider" placeholder="Ryttare" maxLength={200} required aria-label="Ryttare" />
          <input name="gross" placeholder="Terminsavgift inkl. moms (kr)" inputMode="decimal" required aria-label="Terminsavgift" />
          <input type="date" name="invoiced_on" defaultValue={t} aria-label="Fakturadatum" /><button className="secondary">Fakturera terminsavgift</button>
        </form>
        <table className="small"><tbody>{tm.riders.map((r) => <tr key={r.id} className="rs-rider" data-rider={r.rider}><td>{r.rider}</td><td className="num">{kr(r.gross)}</td><td>{r.invoiced_on}</td>
          <td>{r.paid_on ? <span className="good">Betald {r.paid_on}</span> : <form action={enrollPaidAction.bind(null, id, r.id)} className="row">{r.late && <span className="bad">Obetald</span>}<input type="hidden" name="date" value={t} />{bank}<button className="secondary">Betald</button></form>}</td></tr>)}</tbody></table>
      </div>)}
      <h2>Inackordering</h2>
      <form action={horseAction.bind(null, id)} className="row rs-horse">
        <input name="name" placeholder="Häst" maxLength={100} required aria-label="Häst" />
        <input name="owner" placeholder="Ägare" maxLength={200} required aria-label="Ägare" />
        <input name="fee" placeholder="Månadsavgift inkl. moms (kr)" inputMode="decimal" required aria-label="Månadsavgift" />
        <input type="date" name="starts" defaultValue={t} aria-label="Avtalet börjar" />
        <label className="small">Slutar <input type="date" name="ends" aria-label="Avtalet slutar" /></label>
        <button>Ställ in häst</button>
      </form>
      {o.horses.map((h) => <div key={h.id} className="card rs-horsecard" data-horse={h.name} style={{ marginBottom: '1rem' }}>
        <h3>{h.name} <span className="muted small">{h.owner} · {kr(h.fee)} kr/mån · från {h.starts}{h.ends && ` till ${h.ends}`}</span></h3>
        {h.left_on ? <p className="muted small">Lämnade stallet {h.left_on}</p> : <>
          {h.overstay && <p className="bad small">Avtalet har gått ut men hästen står kvar</p>}
          <form action={extraAction.bind(null, id, h.id)} className="row rs-extra">
            <input name="description" placeholder="Tillägg (t.ex. hovslagare)" maxLength={200} required aria-label="Tillägg" />
            <input name="gross" placeholder="Belopp inkl. moms (kr)" inputMode="decimal" required aria-label="Belopp" />
            <input type="date" name="day" defaultValue={t} aria-label="Datum" /><button className="secondary">Lägg till tillägg</button>
          </form>
          <form action={liveryAction.bind(null, id, h.id)} className="row rs-livery">
            <input name="month" defaultValue={o.month} aria-label="Månad" style={{ maxWidth: '7rem' }} />
            <input type="date" name="invoiced_on" defaultValue={t} aria-label="Fakturadatum" /><button className="secondary">Fakturera inackordering</button>
          </form>
          <form action={checkoutAction.bind(null, id, h.id)}><button className="secondary">Skriv ut ur stallet</button></form></>}
        {h.extras.length > 0 && <p className="small">Ofakturerade tillägg: {h.extras.map((x) => `${x.description} ${kr(x.gross)} kr`).join(', ')}</p>}
        <table className="small"><tbody>{h.invoices.map((iv) => <tr key={iv.id} className="rs-inv" data-month={iv.month}><td>{iv.month}</td><td className="num">{kr(iv.gross)}</td><td>{iv.invoiced_on}</td>
          <td>{iv.paid_on ? <span className="good">Betald {iv.paid_on}</span> : <form action={liveryPaidAction.bind(null, id, iv.id)} className="row">{iv.late && <span className="bad">Obetald över {LATE_DAYS} dagar</span>}<input type="hidden" name="date" value={t} />{bank}<button className="secondary">Betald</button></form>}</td></tr>)}</tbody></table>
      </div>)}
      <h2>Foder och strö</h2>
      <form action={feedAction.bind(null, id)} className="row rs-feed">
        <input name="description" placeholder="Hö, kraftfoder, spån …" maxLength={200} required aria-label="Beskrivning" />
        <select name="horse_id" defaultValue="" aria-label="Häst"><option value="">Hela stallet</option>{o.horses.filter((h) => !h.left_on).map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}</select>
        <input name="gross" placeholder="Belopp inkl. moms (kr)" inputMode="decimal" required aria-label="Belopp" />
        <select name="vat_rate" defaultValue="25" aria-label="Momssats"><option value="25">25 %</option><option value="12">12 %</option><option value="0">0 %</option></select>
        <input type="date" name="day" defaultValue={t} aria-label="Datum" />{bank}<button>Bokför foder</button>
      </form>
      <table className="small"><tbody>{o.feed.map((f) => <tr key={f.id}><td>{f.day}</td><td>{f.horse ?? 'Hela stallet'}</td><td>{f.description}</td><td className="num">{kr(f.gross)}</td></tr>)}</tbody></table>
    </div>
  );
}
