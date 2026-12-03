import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { overview } from '@/lib/services/investor-deduction';
import { eventAction, issueAction, kuAction, subAction } from './actions';

export const dynamic = 'force-dynamic';

const RECAPTURE: Record<string, string> = { disposed: 'Avyttrad inom innehavstiden – avdraget återförs', value_transfer: 'Värdeöverföring – avdraget kan återföras' };

export default async function InvestorDeduction({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const o = await overview(company.id);
  const id = company.id;
  return (
    <div style={{ maxWidth: 1150 }}>
      <h1>Investeraravdrag</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Fysiska personer som köper andelar vid nyemission i ett mindre företag kan dra av hälften av betalt belopp, högst 650 000 kr per år (inkomstskattelagen 43 kap). Företaget ska bland annat ha färre än 50 anställda,
        högst 80 mnkr i nettoomsättning eller balansomslutning och ett löneunderlag på minst 300 000 kr. Företaget lämnar kontrolluppgift (KU28) senast 31 januari året efter betalningsåret.
        Avyttras andelarna före utgången av femte året efter betalningsåret, eller sker en värdeöverföring, återförs avdraget hos investeraren.</p>
      {o.issues.map((i) => <div key={i.id} className="card id-issue" data-name={i.name} data-qualifies={String(i.qualifies)}>
        <h2>{i.name} <span className="muted small">betalningsår {i.paid_year}</span></h2>
        <ul className="small">{i.checks.map((c) => <li key={c.key} className={c.ok ? 'good' : 'bad'} data-check={c.key}>{c.ok ? '✓' : '✗'} {c.label}</li>)}</ul>
        <div className="row">
          <div className="card stat"><div className="label">Betalt</div><div className="value">{kr(i.raised)}</div></div>
          <div className="card stat"><div className="label">Avdragsunderlag</div><div className="value id-deduction">{kr(i.deductionTotal)}</div></div>
          <div className="card stat"><div className="label">KU28</div><div className="value small id-ku">{i.ku_submitted_on ? `Lämnad ${i.ku_submitted_on}` : i.qualifies ? <span className={i.kuLate ? 'bad' : ''}>Senast {i.kuDue}</span> : 'Ingen – villkoren är inte uppfyllda'}</div></div>
        </div>
        <table className="small"><thead><tr><th>Investerare</th><th>Betald</th><th className="num">Aktier</th><th className="num">Betalt</th><th className="num">Röster</th><th className="num">Avdrag</th><th>Innehav till {i.holdUntil}</th></tr></thead>
          <tbody>{i.subs.map((s) => <tr key={s.id} className="id-sub" data-investor={s.investor}>
            <td>{s.investor}<div className="muted">{s.pnr.slice(0, 8)}-{s.pnr.slice(8)}</div></td><td>{s.paid_on}</td><td className="num">{s.shares}</td><td className="num">{kr(s.paid)}</td>
            <td className={`num ${s.votesOk ? '' : 'bad'}`}>{s.votes_pct} %</td><td className="num id-sdeduction">{kr(s.deduction)}</td>
            <td>{s.recapture ? <span className="bad id-recapture">{RECAPTURE[s.recapture]}</span> : null}
              {!s.disposed_on && <details><summary className="small">Avyttring eller värdeöverföring</summary><form action={eventAction.bind(null, id, s.id)} className="row">
                <input type="date" name="disposed_on" aria-label="Avyttrad" /><input name="value_transfer" inputMode="decimal" placeholder="Värdeöverföring kr" style={{ maxWidth: '9rem' }} /><button className="secondary">Spara</button></form></details>}</td></tr>)}
            {!i.subs.length && <tr><td colSpan={7} className="muted">Inga förvärv registrerade.</td></tr>}</tbody></table>
        <form action={subAction.bind(null, id, i.id)} className="row">
          <input name="investor" placeholder="Investerare" maxLength={200} required aria-label="Investerare" />
          <input name="pnr" placeholder="Personnummer ÅÅÅÅMMDDNNNN" maxLength={13} required aria-label="Personnummer" />
          <input name="shares" inputMode="numeric" placeholder="Aktier" required aria-label="Aktier" style={{ maxWidth: '6rem' }} />
          <input name="paid" inputMode="decimal" placeholder="Betalt kr" required aria-label="Betalt" style={{ maxWidth: '9rem' }} />
          <input type="date" name="paid_on" defaultValue={`${i.paid_year}-${today().slice(5)}`} aria-label="Betalningsdag" />
          <input name="votes_pct" inputMode="decimal" placeholder="Röster %" aria-label="Röster med närstående %" style={{ maxWidth: '6rem' }} />
          <button className="secondary">Lägg till förvärv</button>
        </form>
        {i.qualifies && !i.ku_submitted_on && i.subs.length > 0 && <form action={kuAction.bind(null, id, i.id)} className="row"><input type="date" name="ku_submitted_on" defaultValue={today()} aria-label="Lämnad" /><button className="secondary">KU28 lämnad</button></form>}
      </div>)}
      <h2>Ny emission</h2>
      <form action={issueAction.bind(null, id)} className="card">
        <div className="row">
          <label>Emission<input name="name" maxLength={200} required /></label>
          <label>Betalningsår<input name="paid_year" inputMode="numeric" defaultValue={today().slice(0, 4)} style={{ maxWidth: '5rem' }} /></label>
          <label>Medelantal anställda och delägare<input name="avg_employees" inputMode="decimal" style={{ maxWidth: '6rem' }} /></label>
        </div>
        <div className="row">
          <label>Nettoomsättning (kr)<input name="turnover" inputMode="decimal" /></label>
          <label>Balansomslutning (kr)<input name="balance_total" inputMode="decimal" /></label>
          <label>Löneunderlag (kr)<input name="payroll_base" inputMode="decimal" /></label>
        </div>
        <div className="row">
          <label className="row small"><input type="checkbox" name="main_business" defaultChecked /> Bedriver till huvudsaklig del rörelse</label>
          <label className="row small"><input type="checkbox" name="difficulty" /> I ekonomiska svårigheter</label>
          <label className="row small"><input type="checkbox" name="listed" /> Marknadsnoterat</label>
        </div>
        <button>Registrera emission</button>
      </form>
    </div>
  );
}
