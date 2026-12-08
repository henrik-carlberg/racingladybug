import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { overview } from '@/lib/services/fishing';
import { COSTS, NOTE_DAYS } from '@/lib/fishing';
import { costAction, landAction, noteAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function Fiske({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const o = await overview(company.id);
  const id = company.id, t = today();
  const kg = (n: number) => String(Math.round(n * 100) / 100).replace('.', ',');
  return (
    <div style={{ maxWidth: 1250 }}>
      <h1>Yrkesfiske</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Landningar registreras per art och säljs till en förstahandsköpare som utfärdar en avräkningsnota – fisk har 12 % moms. Landningar utan nota efter {NOTE_DAYS} dagar markeras.
        Kvotleasing och bränsle köps med 25 % moms, fiskelicensen är en avgift utan moms.</p>
      <h2>Ny landning</h2>
      <form action={landAction.bind(null, id)} className="row fi-land">
        <input name="species" placeholder="Art, t.ex. torsk" maxLength={100} required aria-label="Art" /><input name="kg" placeholder="Kilo" inputMode="decimal" required aria-label="Kilo" style={{ maxWidth: '6rem' }} />
        <input name="buyer" placeholder="Förstahandsköpare" maxLength={200} required aria-label="Köpare" /><input type="date" name="day" defaultValue={t} aria-label="Landningsdag" /><button>Registrera landning</button>
      </form>
      {o.landings.length > 0 && <table><thead><tr><th>Dag</th><th>Art</th><th className="num">Kg</th><th>Köpare</th><th>Nota</th></tr></thead>
        <tbody>{o.landings.map((l) => <tr key={l.id} className="fi-row" data-species={l.species}>
          <td>{l.day}</td><td>{l.species}</td><td className="num">{kg(l.kg)}</td><td>{l.buyer}</td>
          <td>{l.note_on ? <span className="good small">Nota {l.note_no} {l.note_on}: {kr(l.net ?? 0)} kr</span> : <>{l.late && <span className="bad fi-late">Nota saknas </span>}
            <form action={noteAction.bind(null, id, l.id)} className="row fi-note" style={{ display: 'inline-flex' }}><input name="note_no" placeholder="Notanr" maxLength={50} aria-label="Notanummer" style={{ maxWidth: '6rem' }} />
              <input name="net" placeholder="Belopp exkl. moms" inputMode="decimal" aria-label="Belopp" style={{ maxWidth: '8rem' }} /><input type="hidden" name="date" value={t} /><button className="secondary">Bokför nota</button></form></>}</td>
        </tr>)}</tbody></table>}
      {o.species.length > 0 && <><h2>Fångst {o.year}</h2>
        <table><thead><tr><th>Art</th><th className="num">Kg</th><th className="num">Avräknat</th><th className="num">Kr/kg</th></tr></thead>
          <tbody>{o.species.map((s) => <tr key={s.species} className="fi-sp" data-species={s.species}><td>{s.species}</td><td className="num fi-kg">{kg(s.kg)}</td><td className="num">{kr(s.net)}</td><td className="num fi-avg">{kr(s.avg)}</td></tr>)}</tbody></table></>}
      <h2>Kostnad</h2>
      <form action={costAction.bind(null, id)} className="row fi-cost">
        <select name="kind" aria-label="Typ">{Object.entries(COSTS).map(([k, [l, r]]) => <option key={k} value={k}>{l} ({r} %)</option>)}</select>
        <input name="description" placeholder="Beskrivning" maxLength={200} aria-label="Beskrivning" /><input name="gross" placeholder="Belopp inkl. moms" inputMode="decimal" required aria-label="Belopp" />
        <input type="date" name="day" defaultValue={t} aria-label="Datum" /><input name="bank_account" defaultValue="1930" inputMode="numeric" aria-label="Bankkonto" style={{ maxWidth: '5rem' }} /><button className="secondary">Bokför kostnad</button>
      </form>
    </div>
  );
}
