import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { overview } from '@/lib/services/bowling';
import { leagueAction, partyAction, recognizeAction, visitAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function Bowling({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const o = await overview(company.id);
  const id = company.id, t = today();
  const pending = o.leagues.reduce((s, l) => s + l.pending, 0);
  return (
    <div style={{ maxWidth: 1300 }}>
      <h1>Bowlinghall</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Banhyra är tillträde till idrottsutövning med 6 % moms, mat och alkoholfri dryck 12 % och skohyra, alkohol och varor 25 %. Kalaspaket fördelas på bowling, mat och kalaspåse efter listpriserna.
        Seriespel faktureras per lag i förskott och intäktsförs jämnt per månad över säsongen.</p>
      <h2>Banbokning</h2>
      <form action={visitAction.bind(null, id)} className="row bw-visit">
        <input name="customer" placeholder="Kund" maxLength={200} required aria-label="Kund" /><input name="lanes" placeholder="Banor" inputMode="numeric" required aria-label="Banor" style={{ maxWidth: '5rem' }} />
        <input name="hours" placeholder="Timmar" inputMode="decimal" required aria-label="Timmar" style={{ maxWidth: '5rem' }} /><input name="rate" placeholder="Pris per bantimme" inputMode="decimal" required aria-label="Pris per bantimme" />
        <input name="food" placeholder="Mat och dryck (12 %)" inputMode="decimal" aria-label="Mat och dryck" /><input name="shop" placeholder="Skohyra och varor (25 %)" inputMode="decimal" aria-label="Skohyra och varor" />
        <input type="date" name="day" defaultValue={t} aria-label="Datum" /><input name="bank_account" defaultValue="1930" inputMode="numeric" aria-label="Bankkonto" style={{ maxWidth: '5rem' }} /><button>Bokför</button>
      </form>
      <h2>Kalaspaket</h2>
      <form action={partyAction.bind(null, id)} className="row bw-party">
        <input name="customer" placeholder="Kund" maxLength={200} required aria-label="Kund" /><input name="kids" placeholder="Barn" inputMode="numeric" required aria-label="Antal barn" style={{ maxWidth: '5rem' }} />
        <input name="price" placeholder="Pris per barn" inputMode="decimal" required aria-label="Pris per barn" /><input name="list_lanes" placeholder="Listpris bowling" inputMode="decimal" aria-label="Listpris bowling" />
        <input name="list_food" placeholder="Listpris mat" inputMode="decimal" aria-label="Listpris mat" /><input name="list_bag" placeholder="Listpris kalaspåse" inputMode="decimal" aria-label="Listpris kalaspåse" />
        <input type="date" name="day" defaultValue={t} aria-label="Datum" /><input name="bank_account" defaultValue="1930" inputMode="numeric" aria-label="Bankkonto" style={{ maxWidth: '5rem' }} /><button>Bokför</button>
      </form>
      {o.visits.length > 0 && <table><thead><tr><th>Datum</th><th>Kund</th><th className="num">Bowling 6 %</th><th className="num">Mat 12 %</th><th className="num">Varor 25 %</th></tr></thead>
        <tbody>{o.visits.map((v) => <tr key={v.id} className="bw-row" data-kind={v.kind}><td>{v.day}</td><td>{v.customer}{v.kind === 'party' && <span className="muted small"> kalas</span>}</td>
          <td className="num">{kr(v.lanes)}</td><td className="num">{kr(v.food)}</td><td className="num">{kr(v.shop)}</td></tr>)}</tbody></table>}
      <h2>Seriespel</h2>
      <form action={leagueAction.bind(null, id)} className="row bw-league">
        <input name="name" placeholder="Serie" maxLength={100} required aria-label="Serie" /><label className="small">Start <input type="date" name="starts_on" defaultValue={t} aria-label="Säsongsstart" /></label>
        <label className="small">Slut <input type="date" name="ends_on" aria-label="Säsongsslut" required /></label><input name="fee" placeholder="Avgift per lag" inputMode="decimal" required aria-label="Avgift per lag" />
        <input name="teams" placeholder="Lag" inputMode="numeric" required aria-label="Antal lag" style={{ maxWidth: '5rem' }} /><input type="hidden" name="invoiced_on" value={t} /><button>Fakturera</button>
      </form>
      {o.leagues.length > 0 && <table><thead><tr><th>Serie</th><th>Säsong</th><th className="num">Netto</th><th className="num">Intäktsfört</th><th className="num">Att intäktsföra</th></tr></thead>
        <tbody>{o.leagues.map((l) => <tr key={l.id} className="bw-league-row" data-name={l.name}><td>{l.name} <span className="muted small">{l.teams} lag</span></td><td>{l.starts_on} – {l.ends_on}</td>
          <td className="num">{kr(l.net)}</td><td className="num bw-recognized">{kr(l.recognized)}</td><td className="num">{kr(l.pending)}</td></tr>)}</tbody></table>}
      {pending > 0 && <form action={recognizeAction.bind(null, id)} className="row bw-recognize"><input name="month" defaultValue={o.last} maxLength={7} aria-label="Månad" style={{ maxWidth: '6rem' }} />
        <button>Intäktsför t.o.m. månaden ({kr(pending)} kr)</button></form>}
    </div>
  );
}
