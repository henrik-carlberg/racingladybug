import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { overview } from '@/lib/services/grave-care';
import { RENEW_DAYS } from '@/lib/grave-care';
import { contractAction, payAction, plantingAction, recognizeAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function Gravskotsel({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const o = await overview(company.id);
  const id = company.id, t = today();
  const due = o.contracts.reduce((s, c) => s + c.due, 0);
  return (
    <div style={{ maxWidth: 1250 }}>
      <h1>Gravskötsel</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Skötselavtal betalas i förskott för 1–25 år med 25 % moms. Beloppet exklusive moms bokförs som förutbetald intäkt och förs över till intäkt linjärt för varje avtalsmånad som har gått – intäktsför vid varje månads- eller årsbokslut.
        Avtal som löper ut inom {RENEW_DAYS} dagar markeras så att de kan förnyas. Säsongsplanteringar faktureras för sig.</p>
      <h2>Nytt avtal</h2>
      <form action={contractAction.bind(null, id)} className="row gc-new">
        <input name="holder" placeholder="Gravrättsinnehavare" maxLength={200} required aria-label="Gravrättsinnehavare" /><input name="grave" placeholder="Gravplats" maxLength={200} required aria-label="Gravplats" />
        <input name="years" placeholder="År" inputMode="numeric" defaultValue="5" required aria-label="Antal år" style={{ maxWidth: '4rem' }} /><input type="date" name="starts_on" defaultValue={t} aria-label="Startdatum" />
        <input name="gross" placeholder="Pris inkl. moms" inputMode="decimal" required aria-label="Pris" /><button>Spara avtal</button>
      </form>
      <form action={recognizeAction.bind(null, id)} className="row gc-recognize" style={{ marginTop: '1rem' }}>
        <input type="hidden" name="date" value={t} /><span className="small">{due > 0 ? <strong className="gc-due">{due} avtalsmånader att intäktsföra</strong> : 'Inga avtalsmånader att intäktsföra'}</span><button className="secondary" disabled={!due}>Intäktsför</button>
      </form>
      {o.contracts.length > 0 && <table><thead><tr><th>Gravplats</th><th>Innehavare</th><th>Period</th><th className="num">Pris</th><th className="num">Förutbetalt kvar</th><th>Intäktsfört</th><th></th></tr></thead>
        <tbody>{o.contracts.map((c) => <tr key={c.id} className="gc-row" data-grave={c.grave}>
          <td>{c.grave}</td><td>{c.holder}</td><td>{c.starts_on} – {c.ends}{c.ending && <span className="bad gc-ending"> Förnyas</span>}{c.ended && <span className="muted small"> avslutat</span>}</td>
          <td className="num">{kr(c.gross)}</td><td className="num gc-prepaid">{kr(c.prepaid)}</td><td className="gc-done">{c.done} av {c.years * 12} mån</td>
          <td>{!c.paid_on ? <form action={payAction.bind(null, id, c.id)} className="row gc-pay"><input name="bank_account" defaultValue="1930" inputMode="numeric" aria-label="Bankkonto" style={{ maxWidth: '5rem' }} />
            <input type="hidden" name="date" value={t} /><button className="secondary">Betald</button></form> : <span className="good small">betald {c.paid_on}</span>}</td>
        </tr>)}</tbody></table>}
      {!o.contracts.length && <p className="muted">Inga skötselavtal.</p>}
      <h2>Fakturera plantering</h2>
      <form action={plantingAction.bind(null, id)} className="row gc-plant">
        <input name="customer" placeholder="Kund" maxLength={200} required aria-label="Kund" /><input name="season" placeholder="Säsong (t.ex. Vårplantering)" maxLength={100} required aria-label="Säsong" />
        <select name="contract_id" aria-label="Avtal"><option value="">Inget avtal</option>{o.contracts.map((c) => <option key={c.id} value={c.id}>{c.grave}</option>)}</select>
        <input name="gross" placeholder="Pris inkl. moms" inputMode="decimal" required aria-label="Pris" /><input type="date" name="day" defaultValue={t} aria-label="Fakturadatum" /><button>Fakturera</button>
      </form>
      {o.plantings.length > 0 && <table><thead><tr><th>Datum</th><th>Kund</th><th>Säsong</th><th className="num">Pris</th></tr></thead>
        <tbody>{o.plantings.map((p) => <tr key={p.id}><td>{p.day}</td><td>{p.customer}</td><td>{p.season}</td><td className="num">{kr(p.gross)}</td></tr>)}</tbody></table>}
    </div>
  );
}
