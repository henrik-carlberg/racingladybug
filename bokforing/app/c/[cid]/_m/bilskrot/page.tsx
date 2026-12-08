import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { overview } from '@/lib/services/scrapyard';
import { REPORT_DAYS, SELLERS } from '@/lib/scrapyard';
import { partAction, receiveAction, reportAction, scrapAction } from './actions';
const kg = (n: number) => String(n).replace('.', ',');

export const dynamic = 'force-dynamic';

export default async function Bilskrot({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const o = await overview(company.id);
  const id = company.id, t = today();
  return (
    <div style={{ maxWidth: 1300 }}>
      <h1>Bilskrot</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Fordon köps in från privatpersoner utan moms, från företag med den moms som står på fakturan eller med omvänd skattskyldighet när ett företag säljer ett skrotfordon. Metallskrot säljs till företag med omvänd skattskyldighet (ruta 41, ingen utgående moms) och kräver köparens
        momsregistreringsnummer. Begagnade delar säljs med 25 % moms och mottagningsavgiften bokas på eget konto. Fordon som inte anmälts som skrotade inom {REPORT_DAYS} dagar markeras.</p>
      <h2>Ta emot fordon</h2>
      <form action={receiveAction.bind(null, id)} className="row sy-receive">
        <input name="regno" placeholder="Reg.nr" maxLength={20} required aria-label="Registreringsnummer" style={{ maxWidth: '7rem' }} /><input name="seller" placeholder="Säljare" maxLength={200} required aria-label="Säljare" />
        <select name="seller_kind" aria-label="Säljare är">{Object.entries(SELLERS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        <input name="price" placeholder="Inköpspris inkl. ev. moms" inputMode="decimal" aria-label="Inköpspris" /><input name="vat" placeholder="Moms på fakturan" inputMode="decimal" aria-label="Moms på fakturan" style={{ maxWidth: '8rem' }} /><input name="fee" placeholder="Mottagningsavgift inkl. moms" inputMode="decimal" aria-label="Mottagningsavgift" />
        <input name="weight_kg" placeholder="Vikt (kg)" inputMode="decimal" required aria-label="Vikt" style={{ maxWidth: '6rem' }} /><input type="date" name="received_on" defaultValue={t} aria-label="Mottagen" /><input name="bank_account" defaultValue="1930" inputMode="numeric" aria-label="Bankkonto" style={{ maxWidth: '5rem' }} /><button>Ta emot</button>
      </form>
      {o.vehicles.length > 0 && <table><thead><tr><th>Fordon</th><th>Mottaget</th><th className="num">Inköp</th><th className="num">Vikt</th><th>Skrotning</th></tr></thead>
        <tbody>{o.vehicles.map((v) => <tr key={v.id} className="sy-row" data-regno={v.regno}><td>{v.regno} <span className="muted small">{v.seller}{v.company_seller ? ' (företag)' : ''}</span></td><td>{v.received_on}</td>
          <td className="num">{kr(v.price)}</td><td className="num">{kg(v.weight_kg)} kg</td>
          <td>{v.reported_on ? <span className="small">anmäld {v.reported_on}</span> : <>{v.late && <span className="bad sy-late">Ej anmäld </span>}<form action={reportAction.bind(null, id, v.id)} className="row sy-report">
            <input type="hidden" name="date" value={t} /><button className="secondary">Anmäld som skrotad</button></form></>}</td></tr>)}</tbody></table>}
      <h2>Sälj metallskrot</h2>
      <p className="small">Skrot från anmälda fordon i lager: <strong className="sy-stock">{kg(o.stock)} kg</strong></p>
      <form action={scrapAction.bind(null, id)} className="row sy-scrap">
        <input name="buyer" placeholder="Köpare" maxLength={200} required aria-label="Köpare" /><input name="vat_no" placeholder="Momsreg.nr (SE…01)" maxLength={20} required aria-label="Momsregistreringsnummer" />
        <input name="kg" placeholder="Kilo" inputMode="decimal" required aria-label="Kilo" style={{ maxWidth: '6rem' }} /><input name="net" placeholder="Belopp" inputMode="decimal" required aria-label="Belopp" />
        <input type="date" name="day" defaultValue={t} aria-label="Fakturadatum" /><button>Fakturera</button>
      </form>
      <h2>Sälj begagnad del</h2>
      <form action={partAction.bind(null, id)} className="row sy-part">
        <input name="buyer" placeholder="Köpare" maxLength={200} required aria-label="Köpare" /><input name="item" placeholder="Del" maxLength={200} required aria-label="Del" />
        <input name="gross" placeholder="Pris inkl. moms" inputMode="decimal" required aria-label="Pris" /><input type="date" name="day" defaultValue={t} aria-label="Datum" /><button>Sälj</button>
      </form>
      {o.sales.length > 0 && <table><thead><tr><th>Datum</th><th>Köpare</th><th>Vad</th><th className="num">Belopp</th></tr></thead>
        <tbody>{o.sales.map((s) => <tr key={s.id}><td>{s.day}</td><td>{s.buyer}{s.vat_no && <span className="muted small"> {s.vat_no}</span>}</td>
          <td>{s.kind === 'scrap' ? `Metallskrot ${kg(s.kg ?? 0)} kg (omvänd skattskyldighet)` : s.item}</td><td className="num">{kr(s.amount)}</td></tr>)}</tbody></table>}
    </div>
  );
}
