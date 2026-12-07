import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { overview } from '@/lib/services/haulage';
import { costAction, damageAction, invoiceAction, jobAction, settleAction, truckAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function Akeri({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const o = await overview(company.id);
  const id = company.id, t = today();
  const bank = <input name="bank_account" defaultValue="1930" inputMode="numeric" aria-label="Bankkonto" style={{ maxWidth: '5rem' }} />;
  const truckSel = <select name="truck_id" aria-label="Lastbil">{o.trucks.map((tr) => <option key={tr.id} value={tr.id}>{tr.reg_no}{tr.name ? ` – ${tr.name}` : ''}</option>)}</select>;
  return (
    <div style={{ maxWidth: 1250 }}>
      <h1>Åkeri</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Körningar faktureras samlat per kund och månad med 25 % moms: frakt, bränsletillägg i procent av frakten och vidarefakturerade vägavgifter. Kostnader bokförs per
        lastbil så att resultatet kan följas per bil. Skador på transporterat gods reserveras när de anmäls och regleras när ersättningen betalas.</p>
      <h2>Lastbilar i år</h2>
      <table className="small"><thead><tr><th>Lastbil</th><th className="num">Intäkter</th><th className="num">Kostnader</th><th className="num">Resultat</th></tr></thead>
        <tbody>{o.trucks.map((tr) => <tr key={tr.id} className="hl-truck" data-reg={tr.reg_no}><td>{tr.reg_no} {tr.name}</td><td className="num">{kr(tr.revenue)}</td><td className="num">{kr(tr.cost)}</td>
          <td className={`num hl-result${tr.result < 0 ? ' bad' : ''}`}>{kr(tr.result)}</td></tr>)}
          {!o.trucks.length && <tr><td colSpan={4} className="muted">Inga lastbilar.</td></tr>}</tbody></table>
      <form action={truckAction.bind(null, id)} className="row hl-trucknew">
        <input name="reg_no" placeholder="Reg.nr" maxLength={12} required aria-label="Registreringsnummer" style={{ maxWidth: '7rem' }} />
        <input name="name" placeholder="Namn, t.ex. Scania 1" maxLength={100} aria-label="Namn" />
        <button className="secondary">Lägg till lastbil</button>
      </form>
      {o.trucks.length > 0 && <>
        <h2>Körningar</h2>
        <form action={jobAction.bind(null, id)} className="row hl-job">
          {truckSel}
          <input name="customer" placeholder="Kund" maxLength={200} required aria-label="Kund" />
          <input type="date" name="driven_on" defaultValue={t} aria-label="Datum" />
          <input name="route" placeholder="Sträcka" maxLength={200} aria-label="Sträcka" />
          <input name="freight" placeholder="Frakt exkl. moms (kr)" inputMode="decimal" required aria-label="Frakt" />
          <input name="surcharge_pct" placeholder="Bränsletillägg %" inputMode="decimal" aria-label="Bränsletillägg" style={{ maxWidth: '8rem' }} />
          <input name="tolls" placeholder="Vägavgifter (kr)" inputMode="decimal" aria-label="Vägavgifter" />
          <button>Registrera körning</button>
        </form>
        <table className="small"><thead><tr><th>Datum</th><th>Kund</th><th>Sträcka</th><th className="num">Frakt</th><th>Tillägg</th><th className="num">Vägavgifter</th><th></th></tr></thead>
          <tbody>{o.jobs.map((j) => <tr key={j.id} className="hl-jobrow" data-route={j.route}><td>{j.driven_on}</td><td>{j.customer}</td><td>{j.route}</td><td className="num">{kr(j.freight)}</td><td>{j.surcharge_pct ? `${String(j.surcharge_pct).replace('.', ',')} %` : ''}</td>
            <td className="num">{j.tolls ? kr(j.tolls) : ''}</td>
            <td><div className="row">{j.invoice_id ? <span className="good">Fakturerad</span> : <span className="muted">Ej fakturerad</span>}
              <details><summary className="small">Godsskada</summary><form action={damageAction.bind(null, id, j.id)} className="row hl-damage">
                <input name="description" placeholder="Beskrivning" maxLength={200} required aria-label="Beskrivning" />
                <input name="reserve" placeholder="Beräknad ersättning (kr)" inputMode="decimal" required aria-label="Beräknad ersättning" />
                <input type="hidden" name="date" value={t} /><button className="secondary">Anmäl skada</button></form></details></div></td></tr>)}</tbody></table>
        {o.customers.map((c) => <div key={c.customer} className="row hl-toinvoice" data-customer={c.customer}>
          <span>{c.customer}: {kr(c.net)} kr exkl. moms att fakturera</span>
          {c.periods.map((p) => <form key={p} action={invoiceAction.bind(null, id)}><input type="hidden" name="customer" value={c.customer} /><input type="hidden" name="period" value={p} /><button>Fakturera {p}</button></form>)}
        </div>)}
        <h2>Kostnader</h2>
        <form action={costAction.bind(null, id)} className="row hl-cost">
          {truckSel}
          <select name="kind" aria-label="Typ"><option value="fuel">Drivmedel</option><option value="maintenance">Underhåll och däck</option><option value="other">Övrigt</option></select>
          <input type="date" name="day" defaultValue={t} aria-label="Datum" />
          <input name="gross" placeholder="Belopp inkl. moms (kr)" inputMode="decimal" required aria-label="Belopp" />
          {bank}<button className="secondary">Bokför kostnad</button>
        </form>
      </>}
      <h2>Godsskador</h2>
      <div className="row small"><span>Avsatt för skador <b className="hl-provision">{kr(o.provision)}</b> kr</span></div>
      <table className="small"><thead><tr><th>Anmäld</th><th>Körning</th><th>Skada</th><th className="num">Avsatt</th><th></th></tr></thead>
        <tbody>{o.damages.map((d) => <tr key={d.id} className="hl-dmg" data-desc={d.description}><td>{d.reserved_on}</td><td>{d.job?.route} {d.job?.customer}</td><td>{d.description}</td><td className="num">{kr(d.reserve)}</td>
          <td>{d.settled_on ? <span className="good">Reglerad {d.settled_on}: {kr(d.paid ?? 0)} kr</span> : <form action={settleAction.bind(null, id, d.id)} className="row">
            <input name="paid" placeholder="Utbetalt (kr)" inputMode="decimal" aria-label="Utbetalt" style={{ maxWidth: '8rem' }} /><input type="hidden" name="date" value={t} />{bank}<button className="secondary">Reglera</button></form>}</td></tr>)}
          {!o.damages.length && <tr><td colSpan={5} className="muted">Inga skador.</td></tr>}</tbody></table>
    </div>
  );
}
