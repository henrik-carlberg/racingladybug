import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { overview } from '@/lib/services/golf';
import { dayAction, memberAction, paidAction, recognizeAction } from './actions';

export const dynamic = 'force-dynamic';

const MONTHS = ['', 'januari', 'februari', 'mars', 'april', 'maj', 'juni', 'juli', 'augusti', 'september', 'oktober', 'november', 'december'];

export default async function Golf({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const o = await overview(company.id);
  const id = company.id, t = today();
  const bank = <input name="bank_account" defaultValue="1930" inputMode="numeric" aria-label="Bankkonto" style={{ maxWidth: '5rem' }} />;
  return (
    <div style={{ maxWidth: 1250 }}>
      <h1>Golfanläggning</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Årsavgift, greenfee och rangebollar är tillträde till en idrottsanläggning med 6 % moms; shop och golfbilar har 25 %. Årsavgiften faktureras i förskott och
        fördelas jämnt över säsongens månader april–oktober.</p>
      <h2>Säsong</h2>
      <table className="small"><thead><tr><th>År</th><th className="num">Årsavgifter exkl. moms</th><th className="num">Intäktsfört</th><th className="num">Kvar</th><th></th></tr></thead>
        <tbody>{o.seasons.map((s) => <tr key={s.year} className="gf-season" data-year={s.year}><td>{s.year}</td><td className="num">{kr(s.net)}</td><td className="num">{kr(s.done)}</td><td className="num gf-left">{kr(s.remaining)}</td>
          <td>{s.due ? <form action={recognizeAction.bind(null, id)}><input type="hidden" name="year" value={s.year} /><button className="secondary">Intäktsför {MONTHS[s.next ?? 0]} {kr(s.amount)} kr</button></form>
            : s.next ? <span className="muted">Nästa: {MONTHS[s.next]}</span> : <span className="good">Säsongen klar</span>}</td></tr>)}</tbody></table>
      <h2>Medlemmar</h2>
      <form action={memberAction.bind(null, id)} className="row gf-new">
        <input name="member" placeholder="Medlem" maxLength={200} required aria-label="Medlem" />
        <input name="year" defaultValue={String(o.year)} inputMode="numeric" aria-label="År" style={{ maxWidth: '5rem' }} />
        <input name="gross" placeholder="Årsavgift inkl. moms (kr)" inputMode="decimal" required aria-label="Årsavgift" />
        <input type="date" name="invoiced_on" defaultValue={t} aria-label="Fakturadatum" />
        <button>Fakturera årsavgift</button>
      </form>
      <table className="small"><thead><tr><th>Medlem</th><th>År</th><th className="num">Avgift</th><th>Fakturerad</th><th></th></tr></thead>
        <tbody>{o.members.map((m) => <tr key={m.id} className="gf-member" data-member={m.member}><td>{m.member}</td><td>{m.year}</td><td className="num">{kr(m.gross)}</td><td>{m.invoiced_on}</td>
          <td>{m.paid_on ? <span className="good">Betald {m.paid_on}</span> : <form action={paidAction.bind(null, id, m.id)} className="row">{m.late && <span className="bad">Obetald över 30 dagar</span>}
            <input type="hidden" name="date" value={t} />{bank}<button className="secondary">Betald</button></form>}</td></tr>)}
          {!o.members.length && <tr><td colSpan={5} className="muted">Inga medlemmar.</td></tr>}</tbody></table>
      <h2>Dagskassa</h2>
      <form action={dayAction.bind(null, id)} className="row gf-day">
        <input type="date" name="day" defaultValue={t} aria-label="Datum" />
        <input name="greenfee" placeholder="Greenfee (kr)" inputMode="decimal" aria-label="Greenfee" />
        <input name="range" placeholder="Range (kr)" inputMode="decimal" aria-label="Range" />
        <input name="shop" placeholder="Shop (kr)" inputMode="decimal" aria-label="Shop" />
        <input name="carts" placeholder="Golfbilar (kr)" inputMode="decimal" aria-label="Golfbilar" />
        {bank}<button>Bokför dagen</button>
      </form>
      <table className="small"><thead><tr><th>Dag</th><th className="num">Greenfee</th><th className="num">Range</th><th className="num">Shop</th><th className="num">Golfbilar</th></tr></thead>
        <tbody>{o.days.map((d) => <tr key={d.id}><td>{d.day}</td><td className="num">{kr(d.greenfee)}</td><td className="num">{kr(d.range)}</td><td className="num">{kr(d.shop)}</td><td className="num">{kr(d.carts)}</td></tr>)}</tbody></table>
    </div>
  );
}
