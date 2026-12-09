import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { MARKETS, UNITS } from '@/lib/translation';
import { overview } from '@/lib/services/translation';
import { costAction, invoiceAction, jobAction } from './actions';

export const dynamic = 'force-dynamic';
const pct = (n: number) => String(n).replace('.', ',');

export default async function Translation({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const o = await overview(company.id);
  const id = company.id, t = today();
  const bank = <input name="bank_account" defaultValue="1930" inputMode="numeric" aria-label="Bankkonto" style={{ maxWidth: '5rem' }} />;
  return (
    <div style={{ maxWidth: 1300 }}>
      <h1>Översättningsbyrå</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Uppdrag prissätts per ord eller per timme och frilansande översättare bokas som underkonsulter. Tjänsten beskattas där kunden finns:
        svensk kund 25 % moms, företag i annat EU-land omvänd skattskyldighet (ruta 39) och kund utanför EU utan moms (ruta 40). Marginal per uppdrag och per språkpar.</p>
      <h2>Nytt uppdrag</h2>
      <form action={jobAction.bind(null, id)} className="row ot-job">
        <input name="customer" placeholder="Kund" maxLength={200} required aria-label="Kund" /><select name="market" aria-label="Kunden finns">{Object.entries(MARKETS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        <input name="vat_no" placeholder="Momsnr (EU)" maxLength={20} aria-label="Momsregistreringsnummer" /><input name="pair" placeholder="Språkpar, t.ex. sv-en" maxLength={20} required aria-label="Språkpar" style={{ maxWidth: '8rem' }} />
        <select name="unit" aria-label="Enhet">{Object.entries(UNITS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select><input name="qty" placeholder="Antal" inputMode="numeric" required aria-label="Antal" style={{ maxWidth: '6rem' }} />
        <input name="unit_price" placeholder="Pris per enhet exkl. moms" inputMode="decimal" required aria-label="Pris per enhet" /><label className="small">Leverans <input type="date" name="due_on" defaultValue={t} aria-label="Leverans" /></label><button>Registrera</button>
      </form>
      {o.open.map((j) => <div key={j.id} className="card ot-open" data-customer={j.customer} style={{ marginBottom: '.75rem' }}>
        <strong>{j.customer}</strong> <span className="small">{MARKETS[j.market]}{j.vat_no ? ` ${j.vat_no}` : ''} · {j.pair} · {j.qty} {UNITS[j.unit]} · {kr(j.net)} kr · översättare {kr(j.cost)} kr · leverans {j.due_on}{j.late && <span className="warn"> försenad</span>}</span>
        <form action={costAction.bind(null, id, j.id)} className="row ot-cost"><input name="translator" placeholder="Översättare" maxLength={200} required aria-label="Översättare" /><input name="gross" placeholder="Belopp inkl. moms" inputMode="decimal" required aria-label="Belopp" />
          <select name="rate" aria-label="Moms"><option value="25">25 %</option><option value="0">0 %</option></select><input type="date" name="day" defaultValue={t} aria-label="Datum" />{bank}<button className="small">Bokför översättare</button></form>
        <form action={invoiceAction.bind(null, id, j.id)} className="row ot-invoice"><input type="date" name="day" defaultValue={t} aria-label="Fakturerad" /><button className="small">Fakturera</button></form>
      </div>)}
      {o.invoiced.length > 0 && <table><thead><tr><th>Kund</th><th>Språkpar</th><th>Fakturerad</th><th className="num">Arvode</th><th className="num">Översättare</th><th className="num">Marginal</th><th className="num">%</th></tr></thead>
        <tbody>{o.invoiced.map((j) => <tr key={j.id} className="ot-done-row" data-customer={j.customer}><td>{j.customer}</td><td>{j.pair}</td><td>{j.invoiced_on}</td><td className="num">{kr(j.net)}</td><td className="num">{kr(j.cost)}</td><td className="num ot-margin">{kr(j.margin)}</td><td className="num">{pct(j.pct)}</td></tr>)}</tbody></table>}
      {o.pairs.length > 0 && <><h2>Per språkpar (12 månader)</h2><table className="small"><thead><tr><th>Språkpar</th><th className="num">Uppdrag</th><th className="num">Arvode</th><th className="num">Marginal</th><th className="num">%</th></tr></thead>
        <tbody>{o.pairs.map((p) => <tr key={p.pair} className="ot-pair-row" data-pair={p.pair}><td>{p.pair}</td><td className="num">{p.jobs}</td><td className="num">{kr(p.net)}</td><td className="num">{kr(p.margin)}</td><td className="num ot-pct">{pct(p.pct)}</td></tr>)}</tbody></table></>}
    </div>
  );
}
