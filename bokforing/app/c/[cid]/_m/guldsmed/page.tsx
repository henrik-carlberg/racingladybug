import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { overview } from '@/lib/services/jeweller';
import { PURCHASES, SALES, UNCOLLECTED_DAYS } from '@/lib/jeweller';
import { collectAction, purchaseAction, readyAction, receiveAction, sellAction } from './actions';
const g = (n: number) => String(n).replace('.', ',');

export const dynamic = 'force-dynamic';

export default async function Guldsmed({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const o = await overview(company.id);
  const id = company.id, t = today();
  return (
    <div style={{ maxWidth: 1300 }}>
      <h1>Guldsmed och urmakare</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Reparationer tas emot med förskott och intäktsförs med 25 % moms när kunden hämtar. Guld och smycken köps från privatpersoner utan moms mot personnummer och legitimation.
        Begagnade smycken säljs med vinstmarginalbeskattning – inköp och försäljning bokas på VMB-kontona och momsen räknas på periodens marginal under Vinstmarginalbeskattning.
        Investeringsguld säljs momsfritt (ruta 42) och guld till affinör med omvänd skattskyldighet (ruta 41). Klara reparationer som inte hämtats på {UNCOLLECTED_DAYS} dagar markeras.</p>
      <h2>Reparationer</h2>
      <form action={receiveAction.bind(null, id)} className="row jw-receive">
        <input name="customer" placeholder="Kund" maxLength={200} required aria-label="Kund" /><input name="item" placeholder="Vad ska lagas" maxLength={200} required aria-label="Vad ska lagas" />
        <input name="deposit" placeholder="Förskott" inputMode="decimal" aria-label="Förskott" /><input type="date" name="received_on" defaultValue={t} aria-label="Inlämnad" />
        <input name="bank_account" defaultValue="1930" inputMode="numeric" aria-label="Bankkonto" style={{ maxWidth: '5rem' }} /><button>Ta emot</button>
      </form>
      {o.repairs.length > 0 && <table><thead><tr><th>Kund</th><th>Inlämnad</th><th className="num">Förskott</th><th className="num">Pris</th><th>Status</th></tr></thead>
        <tbody>{o.repairs.map((r) => <tr key={r.id} className="jw-repair" data-item={r.item}><td>{r.customer} <span className="muted small">{r.item}</span></td><td>{r.received_on}</td>
          <td className="num">{kr(r.deposit)}</td><td className="num">{r.price != null ? kr(r.price) : '–'}</td>
          <td>{r.collected_on ? <span className="small">hämtad {r.collected_on}</span> : !r.ready_on
            ? <form action={readyAction.bind(null, id, r.id)} className="row jw-ready"><input name="price" placeholder="Pris inkl. moms" inputMode="decimal" required aria-label="Pris" style={{ maxWidth: '8rem' }} /><input type="hidden" name="date" value={t} /><button className="secondary">Klar</button></form>
            : <>{r.late && <span className="bad jw-late">Ej hämtad </span>}<form action={collectAction.bind(null, id, r.id)} className="row jw-collect"><input type="hidden" name="date" value={t} /><input type="hidden" name="bank_account" value="1930" /><button className="secondary">Hämtad och betald</button></form></>}</td></tr>)}</tbody></table>}
      <h2>Köp från privatperson</h2>
      <form action={purchaseAction.bind(null, id)} className="row jw-purchase">
        <select name="kind" aria-label="Typ av inköp">{Object.entries(PURCHASES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        <input name="seller" placeholder="Säljare" maxLength={200} required aria-label="Säljare" /><input name="pnr" placeholder="Personnummer" maxLength={20} required aria-label="Personnummer" autoComplete="off" />
        <input name="id_doc" placeholder="Legitimation (typ och nr)" maxLength={100} required aria-label="Legitimation" /><input name="item" placeholder="Vad" maxLength={200} required aria-label="Vad" />
        <input name="grams" placeholder="Gram" inputMode="decimal" required aria-label="Gram" style={{ maxWidth: '5rem' }} /><input name="fineness" placeholder="Karat eller ‰" required aria-label="Halt" style={{ maxWidth: '6rem' }} />
        <input name="price" placeholder="Pris" inputMode="decimal" required aria-label="Pris" /><input type="date" name="day" defaultValue={t} aria-label="Datum" />
        <input name="bank_account" defaultValue="1930" inputMode="numeric" aria-label="Bankkonto" style={{ maxWidth: '5rem' }} /><button>Köp</button>
      </form>
      {o.purchases.length > 0 && <table><thead><tr><th>Datum</th><th>Säljare</th><th>Vad</th><th className="num">Vikt</th><th className="num">Pris</th></tr></thead>
        <tbody>{o.purchases.map((p) => <tr key={p.id} className="jw-bought"><td>{p.day}</td><td>{p.seller} <span className="muted small jw-pnr">{p.pnr}</span></td><td>{p.item} <span className="muted small">{PURCHASES[p.kind]}</span></td>
          <td className="num">{g(p.grams)} g {p.fineness}/1000</td><td className="num">{kr(p.price)}</td></tr>)}</tbody></table>}
      <h2>Sälj</h2>
      <p className="small">Smältguld i lager: <strong className="jw-melt">{g(o.melt)} g rent guld</strong></p>
      <form action={sellAction.bind(null, id)} className="row jw-sell">
        <select name="kind" aria-label="Typ av försäljning">{Object.entries(SALES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        <input name="buyer" placeholder="Köpare" maxLength={200} required aria-label="Köpare" /><input name="item" placeholder="Vad" maxLength={200} required aria-label="Vad" />
        <input name="amount" placeholder="Belopp (inkl. ev. moms)" inputMode="decimal" required aria-label="Belopp" />
        <input name="vat_no" placeholder="Affinörens momsreg.nr" maxLength={20} aria-label="Momsregistreringsnummer" /><input name="fine_grams" placeholder="Gram rent guld (affinör)" inputMode="decimal" aria-label="Gram rent guld" />
        <input type="date" name="day" defaultValue={t} aria-label="Datum" /><input name="bank_account" defaultValue="1930" inputMode="numeric" aria-label="Bankkonto" style={{ maxWidth: '5rem' }} /><button>Sälj</button>
      </form>
      {o.sales.length > 0 && <table><thead><tr><th>Datum</th><th>Köpare</th><th>Vad</th><th className="num">Belopp</th></tr></thead>
        <tbody>{o.sales.map((s) => <tr key={s.id} className="jw-sale" data-kind={s.kind}><td>{s.day}</td><td>{s.buyer}{s.vat_no && <span className="muted small"> {s.vat_no}</span>}</td><td>{s.item} <span className="muted small">{SALES[s.kind]}</span></td>
          <td className="num">{kr(s.amount)}</td></tr>)}</tbody></table>}
    </div>
  );
}
