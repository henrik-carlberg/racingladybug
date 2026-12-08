import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { overview } from '@/lib/services/recycling';
import { PAYMENTS } from '@/lib/recycling';
import { buyAction, gradeAction, identityAction, sellAction } from './actions';

export const dynamic = 'force-dynamic';
const kg = (n: number) => String(n).replace('.', ',');

export default async function Atervinning({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const o = await overview(company.id);
  const id = company.id, t = today();
  const grade = <select name="grade_id" aria-label="Sort" required>{o.grades.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</select>;
  return (
    <div style={{ maxWidth: 1250 }}>
      <h1>Återvinning och skrot</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Köp av skrot från företag har omvänd skattskyldighet – du redovisar momsen själv (ruta 23, 30 och 48). Köp från privatpersoner är utan moms, men säljarens identitet ska antecknas.
        Skrot får inte betalas kontant. Försäljning till återvinnare i Sverige faktureras utan moms med omvänd skattskyldighet.</p>
      <h2>Sorter</h2>
      <form action={gradeAction.bind(null, id)} className="row rc-grade"><input name="name" placeholder="Sort (t.ex. Koppar)" maxLength={100} required aria-label="Sort" /><button className="secondary">Lägg till sort</button></form>
      <table className="small"><thead><tr><th>Sort</th><th className="num">Köpt kg</th><th className="num">Sålt kg</th><th className="num">Lager kg</th><th className="num">Snittpris kr/kg</th><th className="num">Försäljning</th><th className="num">Marginal</th></tr></thead>
        <tbody>{o.grades.map((g) => <tr key={g.id} className="rc-g" data-grade={g.name}><td>{g.name}</td><td className="num">{kg(g.boughtKg)}</td><td className="num">{kg(g.soldKg)}</td><td className="num rc-stock">{kg(g.stockKg)}</td>
          <td className="num">{kr(g.avgCost)}</td><td className="num">{kr(g.soldNet)}</td><td className={`num rc-margin ${g.margin < 0 ? 'bad' : ''}`}>{kr(g.margin)}</td></tr>)}</tbody></table>
      {o.grades.length > 0 && <>
        <h2>Vågsedel (inköp)</h2>
        <form action={buyAction.bind(null, id)} className="row rc-buy">
          {grade}<input name="seller" placeholder="Säljare" maxLength={200} required aria-label="Säljare" />
          <select name="seller_kind" defaultValue="private" aria-label="Säljartyp"><option value="private">Privatperson</option><option value="company">Företag (omvänd moms)</option></select>
          <input name="id_number" placeholder="Person-/org.nr" maxLength={20} aria-label="Person- eller organisationsnummer" autoComplete="off" />
          <input name="kg" placeholder="Kilo" inputMode="decimal" required aria-label="Kilo" style={{ maxWidth: '6rem' }} /><input name="price_per_kg" placeholder="Kr/kg" inputMode="decimal" required aria-label="Pris per kilo" style={{ maxWidth: '6rem' }} />
          <select name="payment" defaultValue="bank" aria-label="Betalning">{Object.entries(PAYMENTS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
          <input name="bank_account" defaultValue="1930" inputMode="numeric" aria-label="Bankkonto" style={{ maxWidth: '5rem' }} /><input type="date" name="day" defaultValue={t} aria-label="Datum" /><button>Bokför vågsedel</button>
        </form>
        <table className="small"><thead><tr><th>Dag</th><th>Sort</th><th>Säljare</th><th className="num">Kg</th><th className="num">Kr/kg</th><th className="num">Belopp</th><th>Identitet</th></tr></thead>
          <tbody>{o.purchases.map((p) => <tr key={p.id} className="rc-prow" data-seller={p.seller}><td>{p.day}</td><td>{p.grade}</td><td>{p.seller}{p.seller_kind === 'company' && <span className="muted"> (omvänd moms {kr(p.vat)})</span>}</td>
            <td className="num">{kg(p.kg)}</td><td className="num">{kr(p.price_per_kg)}</td><td className="num">{kr(p.net)}</td>
            <td>{p.noId ? <><span className="bad rc-noid">Identitet saknas </span><form action={identityAction.bind(null, id, p.id)} className="row rc-id"><input name="id_number" placeholder="Personnummer" maxLength={20} aria-label="Personnummer" autoComplete="off" /><button className="secondary">Spara</button></form></> : p.id_number}</td></tr>)}</tbody></table>
        <h2>Försäljning</h2>
        <form action={sellAction.bind(null, id)} className="row rc-sell">
          {grade}<input name="buyer" placeholder="Köpare" maxLength={200} required aria-label="Köpare" /><input name="buyer_orgnr" placeholder="Köparens org.nr" maxLength={20} required aria-label="Köparens organisationsnummer" />
          <input name="kg" placeholder="Kilo" inputMode="decimal" required aria-label="Kilo" style={{ maxWidth: '6rem' }} /><input name="net" placeholder="Belopp (kr)" inputMode="decimal" required aria-label="Belopp" />
          <input type="date" name="day" defaultValue={t} aria-label="Fakturadatum" /><button className="secondary">Fakturera</button>
        </form>
        <table className="small"><tbody>{o.sales.map((s) => <tr key={s.id}><td>{s.day}</td><td>{s.grade}</td><td>{s.buyer}</td><td className="num">{kg(s.kg)} kg</td><td className="num">{kr(s.net)}</td></tr>)}</tbody></table>
      </>}
    </div>
  );
}
