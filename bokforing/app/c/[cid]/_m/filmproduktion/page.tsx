import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { overview } from '@/lib/services/film';
import { MARKETS } from '@/lib/film';
import { costAction, deliverAction, presaleAction, saleAction, startAction, supportAction } from './actions';

export const dynamic = 'force-dynamic';
const KIND: Record<string, string> = { cost: 'Kostnad', support: 'Stöd', presale: 'Förköp' };

export default async function Film({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const o = await overview(company.id);
  const id = company.id, t = today();
  const open = o.productions.filter((p) => !p.delivered_on), delivered = o.productions.filter((p) => p.delivered_on);
  const bank = <input name="bank_account" defaultValue="1930" inputMode="numeric" aria-label="Bankkonto" style={{ maxWidth: '5rem' }} />;
  return (
    <div style={{ maxWidth: 1300 }}>
      <h1>Filmproduktion</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Kostnader samlas per produktion som pågående arbete. Produktionsstöd är bidrag utan moms och förköp från tv-bolag eller distributörer är förskott med 25 % moms.
        Vid leverans kostnadsförs produktionen med avdrag för stödet och förköpen intäktsförs. Licenser efter leverans: Sverige 25 %, företag i annat EU-land utan moms (ruta 39) och utanför EU (ruta 40).</p>
      <h2>Ny produktion</h2>
      <form action={startAction.bind(null, id)} className="row fp-start">
        <input name="name" placeholder="Titel" maxLength={150} required aria-label="Titel" /><input name="budget" placeholder="Budget" inputMode="decimal" aria-label="Budget" />
        <label className="small">Planerad leverans <input type="date" name="planned_on" aria-label="Planerad leverans" /></label><button>Starta</button>
      </form>
      {o.productions.length > 0 && <table><thead><tr><th>Produktion</th><th className="num">Budget</th><th className="num">Kostnad</th><th className="num">Av budget</th><th className="num">Stöd</th><th className="num">Förköp</th><th>Leverans</th><th className="num">Senare intäkter</th><th className="num">Resultat</th></tr></thead>
        <tbody>{o.productions.map((p) => <tr key={p.id} className="fp-row" data-name={p.name} data-late={p.late ? '1' : '0'}><td>{p.name}</td><td className="num">{kr(p.budget)}</td><td className="num fp-cost">{kr(p.cost)}</td>
          <td className="num">{p.budget ? `${p.used} %` : ''}</td><td className="num">{kr(p.support)}</td><td className="num">{kr(p.presale)}</td><td>{p.delivered_on ?? (p.planned_on ? `Planerad ${p.planned_on}` : '')}</td>
          <td className="num">{kr(p.later)}</td><td className="num fp-result">{p.result == null ? '' : kr(p.result)}</td></tr>)}</tbody></table>}
      {open.map((p) => <div key={p.id} className="fp-open" data-name={p.name}>
        <h3>{p.name}</h3>
        <form action={costAction.bind(null, id, p.id)} className="row fp-cost-form">
          <input name="what" placeholder="Vad" maxLength={200} required aria-label="Vad" /><input name="gross" placeholder="Belopp inkl. moms" inputMode="decimal" required aria-label="Belopp" />
          <select name="rate" defaultValue="25" aria-label="Momssats"><option value="25">25 %</option><option value="12">12 %</option><option value="6">6 %</option><option value="0">0 %</option></select>
          <input type="date" name="day" defaultValue={t} aria-label="Datum" />{bank}<button>Bokför kostnad</button>
        </form>
        <form action={supportAction.bind(null, id, p.id)} className="row fp-support">
          <input name="party" placeholder="Stödgivare" maxLength={200} required aria-label="Stödgivare" /><input name="amount" placeholder="Stöd" inputMode="decimal" required aria-label="Stöd" />
          <input type="date" name="day" defaultValue={t} aria-label="Utbetalt" />{bank}<button>Bokför stöd</button>
        </form>
        <form action={presaleAction.bind(null, id, p.id)} className="row fp-presale">
          <input name="party" placeholder="Tv-bolag eller distributör" maxLength={200} required aria-label="Köpare" /><input name="gross" placeholder="Belopp inkl. moms" inputMode="decimal" required aria-label="Belopp" />
          <input type="date" name="day" defaultValue={t} aria-label="Betalt" />{bank}<button>Bokför förköp</button>
        </form>
        <form action={deliverAction.bind(null, id, p.id)} className="row fp-deliver"><input type="date" name="date" defaultValue={t} aria-label="Levererad" /><button>Levererad</button></form>
      </div>)}
      {delivered.length > 0 && <>
        <h2>Licensförsäljning</h2>
        {delivered.map((p) => <form key={p.id} action={saleAction.bind(null, id, p.id)} className="row fp-sale" data-name={p.name}>
          <strong>{p.name}</strong><select name="market" aria-label="Marknad">{Object.entries(MARKETS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
          <input name="buyer" placeholder="Köpare" maxLength={200} required aria-label="Köpare" /><input name="vat_no" placeholder="Momsnr (EU)" maxLength={20} aria-label="Momsregistreringsnummer" />
          <input name="net" placeholder="Belopp exkl. moms" inputMode="decimal" required aria-label="Belopp" /><input type="date" name="day" defaultValue={t} aria-label="Fakturerad" /><button>Fakturera</button>
        </form>)}
      </>}
      {o.financing.length > 0 && <table className="small"><thead><tr><th>Datum</th><th>Produktion</th><th>Typ</th><th>Part</th><th className="num">Belopp</th></tr></thead>
        <tbody>{o.financing.map((f) => <tr key={f.id} className="fp-fin-row" data-kind={f.kind}><td>{f.day}</td><td>{f.production}</td><td>{KIND[f.kind]}</td><td>{f.party}</td><td className="num">{kr(f.amount)}</td></tr>)}</tbody></table>}
      {o.sales.length > 0 && <table className="small"><thead><tr><th>Datum</th><th>Produktion</th><th>Marknad</th><th>Köpare</th><th className="num">Netto</th></tr></thead>
        <tbody>{o.sales.map((s) => <tr key={s.id} className="fp-sale-row" data-market={s.market}><td>{s.day}</td><td>{s.production}</td><td>{MARKETS[s.market]}</td><td>{s.buyer}</td><td className="num">{kr(s.net)}</td></tr>)}</tbody></table>}
    </div>
  );
}
