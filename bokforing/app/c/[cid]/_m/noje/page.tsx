import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { overview } from '@/lib/services/amusement';
import { CARD_MONTHS } from '@/lib/amusement';
import { cardAction, dayAction, partyAction, recognizeAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function Noje({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const o = await overview(company.id);
  const id = company.id, t = today();
  const bank = <input name="bank_account" defaultValue="1930" inputMode="numeric" aria-label="Bankkonto" style={{ maxWidth: '5rem' }} />;
  return (
    <div style={{ maxWidth: 1250 }}>
      <h1>Nöjespark och lekland</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Entré har 6 % moms, mat 12 % och varor 25 %. Kalaspaket fördelas på entré, mat och kalaspåse efter listpriserna. Årskort intäktsförs jämnt över {CARD_MONTHS} månader från köpmånaden,
        och kort som ligger efter i intäktsföringen markeras.</p>
      <h2>Dagskassa</h2>
      <form action={dayAction.bind(null, id)} className="row fn-day">
        <input type="date" name="day" defaultValue={t} aria-label="Datum" /><input name="admission" placeholder="Entré inkl. moms" inputMode="decimal" aria-label="Entré" />
        <input name="food" placeholder="Mat inkl. moms" inputMode="decimal" aria-label="Mat" /><input name="merch" placeholder="Varor inkl. moms" inputMode="decimal" aria-label="Varor" />{bank}<button>Bokför dagen</button>
      </form>
      <h2>Kalas</h2>
      <form action={partyAction.bind(null, id)} className="row fn-party">
        <input name="customer" placeholder="Kund" maxLength={200} required aria-label="Kund" /><input type="date" name="day" defaultValue={t} aria-label="Datum" />
        <input name="kids" placeholder="Antal barn" inputMode="numeric" required aria-label="Antal barn" style={{ maxWidth: '6rem' }} /><input name="price" placeholder="Pris/barn inkl. moms" inputMode="decimal" required aria-label="Pris per barn" />
        <input name="admission_net" placeholder="Listpris entré exkl." inputMode="decimal" aria-label="Listpris entré" /><input name="food_net" placeholder="Listpris mat exkl." inputMode="decimal" aria-label="Listpris mat" />
        <input name="bag_net" placeholder="Listpris påse exkl." inputMode="decimal" aria-label="Listpris kalaspåse" />{bank}<button className="secondary">Bokför kalas</button>
      </form>
      <table className="small"><thead><tr><th>Dag</th><th>Kund</th><th className="num">Barn</th><th className="num">Totalt</th><th className="num">Entré</th><th className="num">Mat</th><th className="num">Påse</th></tr></thead>
        <tbody>{o.parties.map((p) => <tr key={p.id} className="fn-prow"><td>{p.day}</td><td>{p.customer}</td><td className="num">{p.kids}</td><td className="num">{kr(p.gross)}</td><td className="num">{kr(p.admission)}</td><td className="num">{kr(p.food)}</td><td className="num">{kr(p.merch)}</td></tr>)}</tbody></table>
      <h2>Årskort</h2>
      <form action={cardAction.bind(null, id)} className="row fn-card">
        <input name="holder" placeholder="Kortinnehavare" maxLength={200} required aria-label="Kortinnehavare" /><input name="gross" placeholder="Pris inkl. moms" inputMode="decimal" required aria-label="Pris" />
        <input type="date" name="sold_on" defaultValue={t} aria-label="Såld" />{bank}<button className="secondary">Sälj årskort</button>
      </form>
      <form action={recognizeAction.bind(null, id)} className="row fn-recognize"><input name="month" defaultValue={o.month} aria-label="Månad" style={{ maxWidth: '7rem' }} /><button className="secondary">Intäktsför månaden</button></form>
      <p className="small">Kvar att intäktsföra: <strong className="fn-deferred">{kr(o.deferred)}</strong> kr</p>
      <table className="small"><thead><tr><th>Kort</th><th>Såld</th><th className="num">Netto</th><th className="num">Intäktsfört</th><th className="num">Månader</th></tr></thead>
        <tbody>{o.cards.map((c) => <tr key={c.id} className="fn-crow" data-holder={c.holder}><td>{c.holder}</td><td>{c.sold_on}</td><td className="num">{kr(c.net)}</td><td className="num">{kr(c.done)}</td>
          <td className="num">{c.n}/{CARD_MONTHS}{c.behind && <span className="bad fn-behind"> Efter</span>}</td></tr>)}</tbody></table>
    </div>
  );
}
