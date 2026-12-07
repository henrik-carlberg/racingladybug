import Link from 'next/link';
import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { overview } from '@/lib/services/game-studio';
import { DEFAULT_LIFE_MONTHS, UNRELEASED_WARN_MONTHS } from '@/lib/game-studio';
import { amortAction, capitalizeAction, gameAction, payoutAction, releaseAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function Spelstudio({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const o = await overview(company.id);
  const id = company.id, t = today();
  return (
    <div style={{ maxWidth: 1250 }}>
      <h1>Spelstudio</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Egna utvecklingsutgifter får aktiveras som balanserade utgifter bara om företaget tillämpar K3 – K2 förbjuder det.{o.ab && ' I aktiebolag förs samma belopp från fritt eget kapital till fond för utvecklingsutgifter, som löses upp i takt med avskrivningarna.'} Avskrivningen
        börjar releasemånaden. Plattformsutbetalningar bokas till kursen vid utbetalningen som försäljning utanför Sverige. Spel som inte släppts {UNRELEASED_WARN_MONTHS} månader efter första aktiveringen markeras för nedskrivningsprövning.</p>
      {!o.k3 && <p className="bad gs-k2">Bolaget tillämpar K2 – utvecklingsutgifter kostnadsförs direkt. Byt till K3 under <Link href={`/c/${id}/bokslut`}>Bokslut</Link> för att kunna aktivera.</p>}
      <h2>Spelprojekt</h2>
      <form action={gameAction.bind(null, id)} className="row gs-game">
        <input name="title" placeholder="Spelets namn" maxLength={200} required aria-label="Spelets namn" />
        <input name="life_months" defaultValue={String(DEFAULT_LIFE_MONTHS)} inputMode="numeric" aria-label="Nyttjandeperiod (månader)" style={{ maxWidth: '5rem' }} /><button className="secondary">Skapa projekt</button>
      </form>
      {o.games.map((g) => <div key={g.id} className="card gs-g" data-title={g.title} style={{ marginBottom: '1rem' }}>
        <h3>{g.title} <span className="muted small">{g.life_months} månader{g.released_on ? ` · släppt ${g.released_on}` : ' · ej släppt'}</span></h3>
        <p className="small">Aktiverat <strong className="gs-cost">{kr(g.cost)}</strong> kr · avskrivet <span className="gs-done">{kr(g.done)}</span> kr ({g.months} mån) · bokfört värde <strong className="gs-book">{kr(g.book)}</strong> kr
          {g.stale && <span className="bad gs-stale"> Inte släppt {UNRELEASED_WARN_MONTHS} månader efter första aktiveringen – pröva nedskrivning</span>}</p>
        {!g.released_on && <>
          {o.k3 && <form action={capitalizeAction.bind(null, id, g.id)} className="row gs-cap"><input name="description" placeholder="Vad (t.ex. löner, konsulter)" maxLength={200} required aria-label="Beskrivning" />
            <input name="amount" placeholder="Belopp (kr)" inputMode="decimal" required aria-label="Belopp" /><input type="date" name="day" defaultValue={t} aria-label="Datum" /><button className="secondary">Aktivera</button></form>}
          <form action={releaseAction.bind(null, id, g.id)} className="row gs-release"><input type="date" name="released_on" defaultValue={t} aria-label="Releasedatum" /><button className="secondary">Släpp spelet</button></form></>}
      </div>)}
      {!o.games.length && <p className="muted">Inga spelprojekt.</p>}
      <h2>Avskrivning</h2>
      <form action={amortAction.bind(null, id)} className="row gs-amort"><input name="month" defaultValue={o.period} aria-label="Månad" style={{ maxWidth: '7rem' }} /><button className="secondary">Skriv av månaden</button></form>
      <h2>Plattformsutbetalningar</h2>
      <form action={payoutAction.bind(null, id)} className="row gs-payout">
        <input name="platform" placeholder="Plattform" maxLength={100} required aria-label="Plattform" />
        <select name="game_id" defaultValue="" aria-label="Spel"><option value="">– Spel –</option>{o.games.map((g) => <option key={g.id} value={g.id}>{g.title}</option>)}</select>
        <input name="currency" defaultValue="USD" maxLength={3} aria-label="Valuta" style={{ maxWidth: '4rem' }} /><input name="foreign_amount" placeholder="Belopp i valutan" inputMode="decimal" required aria-label="Belopp i valuta" />
        <input name="rate" placeholder="Kurs (kr per enhet)" inputMode="decimal" aria-label="Kurs" style={{ maxWidth: '8rem' }} /><input type="date" name="day" defaultValue={t} aria-label="Utbetalningsdag" />
        <input name="bank_account" defaultValue="1930" inputMode="numeric" aria-label="Bankkonto" style={{ maxWidth: '5rem' }} /><button>Bokför utbetalning</button>
      </form>
      <table className="small"><thead><tr><th>Dag</th><th>Plattform</th><th>Spel</th><th className="num">Valuta</th><th className="num">Kurs</th><th className="num">Kronor</th></tr></thead>
        <tbody>{o.payouts.map((p) => <tr key={p.id} className="gs-prow"><td>{p.day}</td><td>{p.platform}</td><td>{p.title}</td><td className="num">{kr(p.foreign_amount)} {p.currency}</td>
          <td className="num">{String(p.rate).replace('.', ',')}</td><td className="num gs-sek">{kr(p.sek)}</td></tr>)}</tbody></table>
    </div>
  );
}
