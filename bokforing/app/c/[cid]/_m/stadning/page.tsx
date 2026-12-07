import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { overview } from '@/lib/services/cleaning';
import { contractAction, invoiceAction, materialAction, rutPaidAction, visitAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function Stadning({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const o = await overview(company.id);
  const id = company.id, t = today();
  const bank = <input name="bank_account" defaultValue="1930" inputMode="numeric" aria-label="Bankkonto" style={{ maxWidth: '5rem' }} />;
  return (
    <div style={{ maxWidth: 1250 }}>
      <h1>Städföretag</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Städning har 25 % moms. Utförda besök faktureras samlat per avtal och månad. Privatkunder får RUT-avdrag med 50 % av arbetskostnaden inklusive moms,
        högst 75 000 kr per person och år – kunden betalar resten och avdraget begärs från Skatteverket. Företagskunder faktureras hela beloppet.</p>
      <div className="row small"><span>RUT som väntar på Skatteverket <b className="st-rutopen">{kr(o.rutOpen)}</b> kr</span></div>
      <h2>Avtal</h2>
      <table className="small"><thead><tr><th>Kund</th><th>Typ</th><th className="num">Per besök exkl. moms</th><th>Ofakturerade besök</th><th></th></tr></thead>
        <tbody>{o.contracts.map((c) => <tr key={c.id} className="st-contract" data-customer={c.customer}>
          <td>{c.customer}{c.pnr && <div className="muted">{c.pnr}</div>}</td><td>{c.kind === 'private' ? 'Privat (RUT)' : 'Företag'}</td><td className="num">{kr(c.price)}</td><td>{c.open}</td>
          <td><div className="row">
            <form action={visitAction.bind(null, id, c.id)} className="row st-visit"><input type="date" name="visited_on" defaultValue={t} aria-label="Besöksdatum" /><button className="secondary">Utfört besök</button></form>
            {c.periods.map((p) => <form key={p} action={invoiceAction.bind(null, id, c.id)}><input type="hidden" name="period" value={p} /><button>Fakturera {p}</button></form>)}
          </div></td></tr>)}
          {!o.contracts.length && <tr><td colSpan={5} className="muted">Inga avtal.</td></tr>}</tbody></table>
      <form action={contractAction.bind(null, id)} className="row st-new">
        <input name="customer" placeholder="Kund" maxLength={200} required aria-label="Kund" />
        <select name="kind" aria-label="Kundtyp"><option value="private">Privatkund (RUT)</option><option value="business">Företag</option></select>
        <input name="pnr" placeholder="Personnummer ÅÅÅÅMMDDNNNN" maxLength={15} aria-label="Personnummer" autoComplete="off" />
        <input name="price" placeholder="Per besök exkl. moms (kr)" inputMode="decimal" required aria-label="Pris per besök" />
        <input type="date" name="start_on" defaultValue={t} aria-label="Startdatum" />
        <button className="secondary">Lägg till avtal</button>
      </form>
      <h2>Fakturor</h2>
      <table className="small"><thead><tr><th>Månad</th><th>Kund</th><th className="num">Netto</th><th className="num">Moms</th><th className="num">RUT</th><th></th></tr></thead>
        <tbody>{o.invoices.map((i) => <tr key={i.id} className="st-invoice" data-customer={i.customer}><td>{i.period}</td><td>{i.customer}</td><td className="num">{kr(i.net)}</td><td className="num">{kr(i.vat)}</td><td className="num">{i.rut ? kr(i.rut) : '–'}</td>
          <td>{i.rut_paid_on ? <span className="good">RUT utbetalt {i.rut_paid_on}</span> : i.rut > 0 && <form action={rutPaidAction.bind(null, id, i.id)} className="row"><input type="hidden" name="date" value={t} />{bank}<button className="secondary">RUT utbetalt</button></form>}</td></tr>)}
          {!o.invoices.length && <tr><td colSpan={6} className="muted">Inga fakturor.</td></tr>}</tbody></table>
      <h2>Städmaterial</h2>
      <form action={materialAction.bind(null, id)} className="row st-material">
        <input type="date" name="day" defaultValue={t} aria-label="Datum" />
        <input name="description" placeholder="Beskrivning" maxLength={200} required aria-label="Beskrivning" />
        <input name="gross" placeholder="Belopp inkl. moms (kr)" inputMode="decimal" required aria-label="Belopp" />
        {bank}<button className="secondary">Bokför material</button>
      </form>
      <table className="small"><tbody>{o.materials.map((m) => <tr key={m.id}><td>{m.day}</td><td>{m.description}</td><td className="num">{kr(m.gross)}</td></tr>)}</tbody></table>
    </div>
  );
}
