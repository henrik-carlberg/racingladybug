import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { overview } from '@/lib/services/tyre-hotel';
import { KINDS, MIN_TREAD } from '@/lib/tyre-hotel';
import { bookAction, changeAction, recognizeAction, setAction, storageAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function Dackhotell({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const o = await overview(company.id);
  const id = company.id, t = today();
  return (
    <div style={{ maxWidth: 1300 }}>
      <h1>Däckhotell</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Förvaring per säsong faktureras i förskott med 25 % moms och intäktsförs dag för dag över säsongen. Hjulskiften och nya däck faktureras med 25 % moms.
        Däck under {MIN_TREAD.winter} mm (vinter) eller {MIN_TREAD.summer} mm (sommar) flaggas för byte. Under skiftesperioderna (1 okt–15 dec och 15 mars–31 maj) visas förvarade satser som saknar bokat skifte.</p>
      <h2>Däcksats</h2>
      <form action={setAction.bind(null, id)} className="row th-set">
        <input name="regno" placeholder="Reg.nr" maxLength={20} required aria-label="Registreringsnummer" style={{ maxWidth: '7rem' }} /><input name="owner" placeholder="Ägare" maxLength={200} required aria-label="Ägare" />
        <select name="kind" aria-label="Typ">{Object.entries(KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        <input name="dims" placeholder="Dimension" maxLength={50} aria-label="Dimension" /><input name="tread_mm" placeholder="Mönsterdjup (mm)" inputMode="decimal" aria-label="Mönsterdjup" style={{ maxWidth: '8rem' }} />
        <input name="rack" placeholder="Hyllplats" maxLength={30} aria-label="Hyllplats" style={{ maxWidth: '6rem' }} /><button>Spara</button>
      </form>
      <form action={recognizeAction.bind(null, id)} className="row th-recognize" style={{ marginTop: '1rem' }}>
        <input type="hidden" name="date" value={t} /><span className="small">Förutbetald förvaring: <strong className="th-prepaid">{kr(o.prepaid)}</strong> kr</span><button className="secondary" disabled={!o.due}>För över intäkt t.o.m. idag</button>
      </form>
      {o.sets.length > 0 && <table><thead><tr><th>Fordon</th><th>Typ</th><th>Mönster</th><th>Plats</th><th>Förvaras till</th><th>Skifte</th><th></th></tr></thead>
        <tbody>{o.sets.map((s) => <tr key={s.id} className="th-row" data-set={`${s.regno}-${s.kind}`}>
          <td>{s.regno} <span className="muted small">{s.owner}</span></td><td>{KINDS[s.kind]} <span className="muted small">{s.dims}</span></td>
          <td>{s.tread_mm != null ? `${String(s.tread_mm).replace('.', ',')} mm` : '–'}{s.replace && <span className="bad th-replace"> Byt</span>}</td><td>{s.rack}</td>
          <td className="th-until">{s.stored_until ?? '–'}</td><td>{s.booked ? <span className="th-booked">bokat {s.booked}</span> : s.waiting ? <span className="bad th-waiting">Ej bokat</span> : (s.last_change ?? '–')}</td>
          <td className="stack">
            {!s.stored_until && <form action={storageAction.bind(null, id, s.id)} className="row th-storage"><input type="date" name="starts_on" defaultValue={t} aria-label="Från" /><input type="date" name="ends_on" aria-label="Till" required />
              <input name="net" placeholder="Pris exkl. moms" inputMode="decimal" required aria-label="Pris" style={{ maxWidth: '7rem' }} /><input type="hidden" name="day" value={t} /><button className="secondary">Fakturera förvaring</button></form>}
            {!s.booked && <form action={bookAction.bind(null, id, s.id)} className="row th-book"><input type="date" name="booked_on" defaultValue={t} aria-label="Skiftestid" /><button className="secondary">Boka skifte</button></form>}
            <form action={changeAction.bind(null, id, s.id)} className="row th-change"><input name="change_net" placeholder="Skifte exkl. moms" inputMode="decimal" required aria-label="Skifte" style={{ maxWidth: '7rem' }} />
              <input name="tyres_net" placeholder="Nya däck exkl. moms" inputMode="decimal" aria-label="Nya däck" style={{ maxWidth: '8rem' }} /><input name="tread_mm" placeholder="Nytt mönsterdjup" inputMode="decimal" aria-label="Nytt mönsterdjup" style={{ maxWidth: '7rem' }} />
              <input type="hidden" name="day" value={t} /><button className="secondary">Skifte utfört</button></form>
          </td></tr>)}</tbody></table>}
      {!o.sets.length && <p className="muted">Inga däcksatser.</p>}
    </div>
  );
}
