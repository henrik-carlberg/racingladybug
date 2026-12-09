import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { overview } from '@/lib/services/studio';
import { costAction, packageAction, publishAction, sessionAction, showAction, sponsorAction } from './actions';

export const dynamic = 'force-dynamic';
const h = (n: number) => String(n).replace('.', ',');

export default async function Studio({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const o = await overview(company.id);
  const id = company.id, t = today();
  const open = o.packages.filter((p) => p.used < p.hours);
  const bank = <input name="bank_account" defaultValue="1930" inputMode="numeric" aria-label="Bankkonto" style={{ maxWidth: '5rem' }} />;
  return (
    <div style={{ maxWidth: 1300 }}>
      <h1>Inspelningsstudio och podd</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Studiotimmar säljs styckvis eller som förbetalda timpaket som intäktsförs per använd timme (25 % moms). Poddsponsring betalas i förväg:
        momsen redovisas vid betalningen och intäkten när avsnittet publiceras. Produktionskostnader per podd ger resultat per podd.</p>
      <h2>Studiotid</h2>
      <form action={sessionAction.bind(null, id)} className="row rs-session">
        <input name="client" placeholder="Kund" maxLength={200} required aria-label="Kund" /><input name="hours" placeholder="Timmar" inputMode="decimal" required aria-label="Timmar" style={{ maxWidth: '6rem' }} />
        <select name="package_id" aria-label="Timpaket"><option value="">Betalas direkt</option>{open.map((p) => <option key={p.id} value={p.id}>{p.client} ({h(p.hours - p.used)} h kvar)</option>)}</select>
        <input name="rate" placeholder="Timpris exkl. moms" inputMode="decimal" aria-label="Timpris" /><input type="date" name="day" defaultValue={t} aria-label="Datum" />{bank}<button>Bokför</button>
      </form>
      <h3>Timpaket</h3>
      <form action={packageAction.bind(null, id)} className="row rs-package">
        <input name="client" placeholder="Kund" maxLength={200} required aria-label="Kund" /><input name="hours" placeholder="Timmar" inputMode="decimal" required aria-label="Timmar" style={{ maxWidth: '6rem' }} />
        <input name="gross" placeholder="Pris inkl. moms" inputMode="decimal" required aria-label="Pris" /><label className="small">Såld <input type="date" name="sold_on" defaultValue={t} aria-label="Såld" /></label>{bank}<button>Sälj timpaket</button>
      </form>
      {o.packages.length > 0 && <table className="small"><thead><tr><th>Kund</th><th>Såld</th><th className="num">Timmar</th><th className="num">Kvar</th><th className="num">Intäktsfört</th></tr></thead>
        <tbody>{o.packages.map((p) => <tr key={p.id} className="rs-package-row" data-client={p.client}><td>{p.client}</td><td>{p.sold_on}</td><td className="num">{h(p.hours)}</td><td className="num rs-left">{h(p.hours - p.used)}</td><td className="num rs-recognized">{kr(p.recognized)}</td></tr>)}</tbody></table>}
      <h2>Poddar</h2>
      <form action={showAction.bind(null, id)} className="row rs-show"><input name="name" placeholder="Podd" maxLength={200} required aria-label="Podd" /><button>Lägg till</button></form>
      {o.shows.length > 0 && <table><thead><tr><th>Podd</th><th className="num">Intäktsförd sponsring</th><th className="num">Ej publicerat</th><th className="num">Kostnader</th><th className="num">Resultat</th><th>Kostnad</th></tr></thead>
        <tbody>{o.shows.map((s) => <tr key={s.id} className="rs-show-row" data-name={s.name}><td>{s.name}</td><td className="num">{kr(s.earned)}</td><td className="num">{kr(s.deferred)}</td><td className="num">{kr(s.cost)}</td><td className="num rs-result">{kr(s.result)}</td>
          <td><form action={costAction.bind(null, id, s.id)} className="row rs-cost"><input name="what" placeholder="Kostnad" maxLength={200} required aria-label="Kostnad" /><input name="gross" placeholder="Inkl. moms" inputMode="decimal" required aria-label="Belopp" />
            <select name="rate" aria-label="Moms"><option value="25">25 %</option><option value="12">12 %</option><option value="6">6 %</option><option value="0">0 %</option></select><input type="date" name="day" defaultValue={t} aria-label="Datum" />{bank}<button className="small">Bokför</button></form></td></tr>)}</tbody></table>}
      {o.shows.length > 0 && <><h3>Sponsring</h3>
        <form action={sponsorAction.bind(null, id)} className="row rs-sponsor">
          <select name="show_id" aria-label="Podd">{o.shows.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select><input name="sponsor" placeholder="Sponsor" maxLength={200} required aria-label="Sponsor" />
          <input name="episode" placeholder="Avsnitt" maxLength={100} required aria-label="Avsnitt" style={{ maxWidth: '7rem' }} /><input name="gross" placeholder="Belopp inkl. moms" inputMode="decimal" required aria-label="Belopp" />
          <label className="small">Betald <input type="date" name="paid_on" defaultValue={t} aria-label="Betald" /></label>{bank}<button>Bokför sponsring</button>
        </form></>}
      {o.sponsors.length > 0 && <table className="small"><thead><tr><th>Podd</th><th>Avsnitt</th><th>Sponsor</th><th>Betald</th><th className="num">Netto</th><th>Publicerat</th></tr></thead>
        <tbody>{o.sponsors.map((p) => <tr key={p.id} className="rs-sponsor-row" data-episode={p.episode}><td>{p.show}</td><td>{p.episode}</td><td>{p.sponsor}</td><td>{p.paid_on}{p.late && <span className="warn"> ej publicerat</span>}</td><td className="num">{kr(p.net)}</td>
          <td>{p.published_on ?? <form action={publishAction.bind(null, id, p.id)} className="row rs-publish"><input type="date" name="day" defaultValue={t} aria-label="Publicerad" /><button className="small">Publicerat</button></form>}</td></tr>)}</tbody></table>}
      {o.sessions.length > 0 && <><h3>Senaste studiopass</h3><table className="small"><tbody>{o.sessions.map((s) => <tr key={s.id}><td>{s.day}</td><td>{s.client}</td><td className="num">{h(s.hours)} h</td><td className="num">{kr(s.net)}</td><td>{s.package_id ? 'timpaket' : ''}</td></tr>)}</tbody></table></>}
    </div>
  );
}
