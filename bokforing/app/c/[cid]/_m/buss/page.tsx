import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { overview } from '@/lib/services/bus';
import { DRIVE_LIMIT_HOURS, INVOICE_DAYS } from '@/lib/bus';
import { contractAction, contractInvoiceAction, costAction, tripAction, tripInvoiceAction, vehicleAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function Buss({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const o = await overview(company.id);
  const id = company.id, t = today();
  const pick = <select name="vehicle_id" aria-label="Buss" required>{o.vehicles.map((v) => <option key={v.id} value={v.id}>{v.reg}{v.name && ` ${v.name}`}</option>)}</select>;
  return (
    <div style={{ maxWidth: 1250 }}>
      <h1>Bussbolag</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Persontransport har 6 % moms. Avtalstrafik indexregleras: månadsbeloppet × aktuellt index ÷ basindex. Resor där föraren arbetat mer än {DRIVE_LIMIT_HOURS} timmar markeras för kontroll
        mot kör- och vilotidsreglerna, och resor som inte fakturerats inom {INVOICE_DAYS} dagar hamnar på att göra-listan.</p>
      <h2>Bussar</h2>
      <form action={vehicleAction.bind(null, id)} className="row bu-vehicle">
        <input name="reg" placeholder="Registreringsnummer" maxLength={10} required aria-label="Registreringsnummer" /><input name="name" placeholder="Benämning" maxLength={100} aria-label="Benämning" />
        <button className="secondary">Lägg till buss</button>
      </form>
      <table className="small"><thead><tr><th>Buss</th><th className="num">Km {o.year}</th><th className="num">Intäkter</th><th className="num">Drivmedel</th><th className="num">Underhåll</th><th className="num">Resultat</th></tr></thead>
        <tbody>{o.vehicles.map((v) => <tr key={v.id} className="bu-veh" data-reg={v.reg}><td>{v.reg} {v.name}</td><td className="num">{v.km}</td><td className="num">{kr(v.revenue)}</td><td className="num">{kr(v.fuel)}</td><td className="num">{kr(v.maintenance)}</td>
          <td className={`num bu-result ${v.result < 0 ? 'bad' : ''}`}>{kr(v.result)}</td></tr>)}</tbody></table>
      {o.vehicles.length > 0 && <>
        <h2>Beställningsresor</h2>
        <form action={tripAction.bind(null, id)} className="row bu-trip">
          {pick}<input name="customer" placeholder="Beställare" maxLength={200} required aria-label="Beställare" /><input type="date" name="day" defaultValue={t} aria-label="Resdag" />
          <input name="km" placeholder="Km" inputMode="numeric" required aria-label="Kilometer" style={{ maxWidth: '5rem' }} /><input name="driver_hours" placeholder="Förartimmar" inputMode="decimal" required aria-label="Förartimmar" style={{ maxWidth: '7rem' }} />
          <input name="net" placeholder="Pris exkl. moms (kr)" inputMode="decimal" required aria-label="Pris" /><button>Registrera resa</button>
        </form>
        <table className="small"><thead><tr><th>Dag</th><th>Buss</th><th>Beställare</th><th className="num">Km</th><th className="num">Förartimmar</th><th className="num">Pris</th><th></th></tr></thead>
          <tbody>{o.trips.map((x) => <tr key={x.id} className="bu-triprow" data-customer={x.customer}><td>{x.day}</td><td>{x.reg}</td><td>{x.customer}</td><td className="num">{x.km}</td>
            <td className="num">{String(x.driver_hours).replace('.', ',')}{x.overHours && <span className="bad bu-over"> Över {DRIVE_LIMIT_HOURS} tim</span>}</td><td className="num">{kr(x.net)}</td>
            <td>{x.invoiced_on ? <span className="good">Fakturerad {x.invoiced_on}</span> : <>{x.late && <span className="bad bu-late">Ej fakturerad efter {INVOICE_DAYS} dagar </span>}
              <form action={tripInvoiceAction.bind(null, id, x.id)} className="bu-invoice"><input type="hidden" name="date" value={t} /><button className="secondary">Fakturera</button></form></>}</td></tr>)}</tbody></table>
        <h2>Kostnader per buss</h2>
        <form action={costAction.bind(null, id)} className="row bu-cost">
          {pick}<select name="kind" defaultValue="fuel" aria-label="Typ"><option value="fuel">Drivmedel</option><option value="maintenance">Underhåll</option></select>
          <input name="gross" placeholder="Belopp inkl. 25 % moms (kr)" inputMode="decimal" required aria-label="Belopp" /><input type="date" name="day" defaultValue={t} aria-label="Datum" />
          <input name="bank_account" defaultValue="1930" inputMode="numeric" aria-label="Bankkonto" style={{ maxWidth: '5rem' }} /><button className="secondary">Bokför kostnad</button>
        </form>
      </>}
      <h2>Avtalstrafik</h2>
      <form action={contractAction.bind(null, id)} className="row bu-contract">
        <input name="customer" placeholder="Kund (region/kommun)" maxLength={200} required aria-label="Kund" /><input name="base" placeholder="Månadsbelopp exkl. moms (kr)" inputMode="decimal" required aria-label="Månadsbelopp" />
        <input name="base_index" placeholder="Basindex" inputMode="decimal" required aria-label="Basindex" style={{ maxWidth: '7rem' }} /><button className="secondary">Spara avtal</button>
      </form>
      {o.contracts.map((c) => <div key={c.id} className="card bu-c" data-customer={c.customer} style={{ marginBottom: '1rem' }}>
        <h3>{c.customer} <span className="muted small">{kr(c.base)} kr/mån vid index {String(c.base_index).replace('.', ',')}</span></h3>
        <form action={contractInvoiceAction.bind(null, id, c.id)} className="row bu-cinv"><input name="period" defaultValue={o.period} aria-label="Månad" style={{ maxWidth: '7rem' }} />
          <input name="index_value" placeholder="Aktuellt index" inputMode="decimal" required aria-label="Aktuellt index" style={{ maxWidth: '7rem' }} /><input type="hidden" name="date" value={t} /><button className="secondary">Fakturera månaden</button></form>
        <table className="small"><thead><tr><th>Månad</th><th className="num">Index</th><th className="num">Netto</th><th className="num">Moms</th></tr></thead>
          <tbody>{c.invoices.map((i) => <tr key={i.id} className="bu-cinvrow"><td>{i.period}</td><td className="num">{String(i.index_value).replace('.', ',')}</td><td className="num">{kr(i.net)}</td><td className="num">{kr(i.vat)}</td></tr>)}</tbody></table>
      </div>)}
    </div>
  );
}
