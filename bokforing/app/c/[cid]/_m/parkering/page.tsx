import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { overview } from '@/lib/services/parking-operator';
import { prevMonth } from '@/lib/parking-operator';
import { areaAction, dayAction, finePaidAction, fineAction, permitAction, recognizeAction, rentAction, writeOffAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function Parkering({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const sp = await searchParams;
  const t = today();
  const month = typeof sp.month === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(sp.month) ? sp.month : prevMonth(t);
  const o = await overview(company.id, month);
  const id = company.id;
  const bank = <input name="bank_account" defaultValue="1930" inputMode="numeric" aria-label="Bankkonto" style={{ maxWidth: '5rem' }} />;
  return (
    <div style={{ maxWidth: 1250 }}>
      <h1>Parkeringsbolag</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Upplåtelse av parkeringsplats i parkeringsverksamhet är momspliktig med 25 %. Kontrollavgifter på privat mark är avtalsvite och ligger utanför momsen; de som inte går att driva in skrivs av tidigast efter 90 dagar.
        Månadskort betalas i förskott och intäktsförs per avslutad månad. Markhyran är en procent av områdets P-avgifter exklusive moms och bokförs när månaden är slut – därefter går det inte att lägga till fler dagar i den månaden.
        (Parkering som förmån för anställda finns under Lön.)</p>
      <form className="row small" method="get"><input name="month" defaultValue={month} aria-label="Månad" style={{ maxWidth: '6rem' }} /><button className="secondary">Visa månad</button></form>
      <h2>Områden {month}</h2>
      <table className="small"><thead><tr><th>Område</th><th className="num">Dagar</th><th className="num">P-avgifter exkl. moms</th><th className="num">Markhyra</th><th></th></tr></thead>
        <tbody>{o.areas.map((a) => <tr key={a.id} className="pk-area" data-name={a.name}>
          <td><b>{a.name}</b>{a.landowner ? <span className="muted"> · {a.landowner}</span> : null}{a.rent_pct ? <span className="muted"> · {a.rent_pct.toString().replace('.', ',')} %</span> : null}</td>
          <td className="num">{a.days}</td><td className="num pk-net">{kr(a.net)}</td><td className="num pk-rent">{kr(a.rent)}</td>
          <td><div className="row">
            <form action={dayAction.bind(null, id, a.id)} className="row"><input type="date" name="day" defaultValue={t} aria-label="Datum" /><input name="gross" placeholder="P-avgifter inkl. moms" inputMode="decimal" required aria-label="P-avgifter" style={{ maxWidth: '9rem' }} />{bank}<button className="secondary">Bokför dag</button></form>
            {a.rent_pct > 0 && (a.rentBooked ? <span className="good">Markhyra bokförd</span> : month < t.slice(0, 7) && <form action={rentAction.bind(null, id, a.id)}><input type="hidden" name="period" value={month} /><button className="secondary">Bokför markhyra {month}</button></form>)}
          </div>
            <details className="small"><summary>Månadskort och kontrollavgift</summary>
              <form action={permitAction.bind(null, id, a.id)} className="row"><input name="holder" placeholder="Innehavare" maxLength={200} required aria-label="Innehavare" /><input name="months" defaultValue="1" inputMode="numeric" aria-label="Månader" style={{ maxWidth: '4rem' }} />
                <input type="date" name="start_on" defaultValue={t} aria-label="Startdatum" /><input name="gross" placeholder="Pris inkl. moms" inputMode="decimal" required aria-label="Pris" style={{ maxWidth: '8rem' }} />{bank}<button className="secondary">Sälj månadskort</button></form>
              <form action={fineAction.bind(null, id, a.id)} className="row"><input name="reg" placeholder="Reg.nr" maxLength={20} required aria-label="Registreringsnummer" style={{ maxWidth: '7rem' }} /><input type="date" name="issued_on" defaultValue={t} aria-label="Datum" />
                <input name="amount" placeholder="Avgift (kr)" inputMode="decimal" required aria-label="Kontrollavgift" style={{ maxWidth: '7rem' }} /><button className="secondary">Utfärda kontrollavgift</button></form>
            </details></td></tr>)}
          {!o.areas.length && <tr><td colSpan={5} className="muted">Inga områden.</td></tr>}</tbody></table>
      <form action={areaAction.bind(null, id)} className="row">
        <input name="name" placeholder="Område" maxLength={120} required aria-label="Område" />
        <input name="landowner" placeholder="Markägare" maxLength={200} aria-label="Markägare" />
        <input name="rent_pct" placeholder="Markhyra %" inputMode="decimal" aria-label="Markhyra i procent" style={{ maxWidth: '6rem' }} />
        <button className="secondary">Lägg till område</button>
      </form>
      <h2>Månadskort</h2>
      <table className="small"><thead><tr><th>Innehavare</th><th>Område</th><th>Period</th><th className="num">Pris</th><th>Intäktsfört</th></tr></thead>
        <tbody>{o.permits.map((p) => <tr key={p.id} className="pk-permit" data-holder={p.holder}><td>{p.holder}</td><td>{p.area}</td><td>{p.start_on} – {p.end}</td><td className="num">{kr(p.gross)}</td>
          <td><span className="pk-recognized">{kr(p.recognized)}</span> av {kr(p.net)} kr {p.earned > p.recognized && <form action={recognizeAction.bind(null, id, p.id)}><input type="hidden" name="date" value={t} /><button className="secondary">Intäktsför {kr(p.earned - p.recognized)} kr</button></form>}</td></tr>)}
          {!o.permits.length && <tr><td colSpan={5} className="muted">Inga månadskort.</td></tr>}</tbody></table>
      <h2>Kontrollavgifter</h2>
      <table className="small"><thead><tr><th>Reg.nr</th><th>Område</th><th>Datum</th><th className="num">Belopp</th><th></th></tr></thead>
        <tbody>{o.fines.map((f) => <tr key={f.id} className="pk-fine" data-reg={f.reg}><td>{f.reg}</td><td>{f.area}</td><td>{f.issued_on}</td><td className="num">{kr(f.amount)}</td>
          <td>{f.paid_on ? <span className="good">Betald {f.paid_on}</span> : f.written_off_on ? <span className="muted pk-written-off">Avskriven {f.written_off_on}</span> : <div className="row">
            <form action={finePaidAction.bind(null, id, f.id)} className="row"><input type="hidden" name="date" value={t} />{bank}<button className="secondary">Betald</button></form>
            {f.writable && <form action={writeOffAction.bind(null, id, f.id)}><input type="hidden" name="date" value={t} /><button className="secondary">Skriv av</button></form>}</div>}</td></tr>)}
          {!o.fines.length && <tr><td colSpan={5} className="muted">Inga kontrollavgifter.</td></tr>}</tbody></table>
    </div>
  );
}
