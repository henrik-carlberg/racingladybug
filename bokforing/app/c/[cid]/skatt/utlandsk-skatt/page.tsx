import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { CARRY_YEARS, KIND_LABELS } from '@/lib/foreign-tax';
import { overview } from '@/lib/services/foreign-tax';
import { computeAction, itemAction, reclaimAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function ForeignTax({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const sp = await searchParams;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const y0 = Number(sp.year), def = Number(today().slice(0, 4));
  const year = Number.isInteger(y0) && y0 >= 2000 && y0 <= 2100 ? y0 : def;
  const o = await overview(company.id, year);
  const id = company.id;
  const y = o.thisYear;
  return (
    <div style={{ maxWidth: 1150 }}>
      <h1>Avräkning av utländsk skatt {year}</h1>
      <Flash searchParams={searchParams} />
      <p className="small"><a href={`?year=${year - 1}`}>← {year - 1}</a> · <a href={`?year=${year + 1}`}>{year + 1} →</a></p>
      <p className="small">Källskatt som dragits utomlands på inkomst som också beskattas i Sverige räknas av mot den svenska skatten – högst med spärrbeloppet, den svenska skatt som belöper på de utländska inkomsterna (lägst 500 kr).
        Skatt utöver skatteavtalets nivå avräknas inte utan återkrävs från källstaten. Det som inte ryms sparas och kan användas de närmaste {CARRY_YEARS} åren. Avräkning begärs på blankett SKV 2706 med inkomstdeklarationen.</p>
      <div className="row">
        <div className="card stat"><div className="label">Utländska inkomster</div><div className="value ft-gross">{kr(o.totals.gross)}</div></div>
        <div className="card stat"><div className="label">Avräkningsbar skatt</div><div className="value ft-creditable">{kr(o.totals.creditable)}</div></div>
        <div className={`card stat ${o.toReclaim ? 'warn' : ''}`}><div className="label">Att återkräva</div><div className="value ft-excess">{kr(o.totals.excess)}</div></div>
      </div>
      <table className="small"><thead><tr><th>Datum</th><th>Land</th><th>Inkomst</th><th className="num">Brutto</th><th className="num">Källskatt</th><th className="num">Avtal</th><th className="num">Avräkningsbart</th><th>Återkrav</th></tr></thead>
        <tbody>{o.rows.map((r) => <tr key={r.id} className="ft-row" data-payer={r.payer}>
          <td>{r.received_on}</td><td>{r.country}</td><td>{r.label}{r.payer ? <div className="muted">{r.payer}</div> : null}</td>
          <td className="num">{kr(r.gross)}</td><td className="num">{kr(r.withheld)}</td><td className="num">{r.treaty_pct != null ? `${r.treaty_pct} %` : '–'}</td><td className="num ft-cred">{kr(r.creditable)}</td>
          <td>{r.excess > 0 || r.reclaim_status !== 'none' ? <>
            <span className="ft-reclaim">{r.reclaim_status === 'refunded' ? `Återbetalt ${kr(r.refunded)}` : r.reclaim_status === 'claimed' ? 'Begärt' : `${kr(r.excess)} att återkräva`}</span>
            {r.reclaim_status !== 'refunded' && <form action={reclaimAction.bind(null, id, year, r.id)} className="row">
              <select name="status" aria-label="Status"><option value="claimed">Begärt</option><option value="refunded">Återbetalt</option></select>
              <input name="refunded" inputMode="decimal" placeholder="Belopp" aria-label="Återbetalt belopp" style={{ maxWidth: '6rem' }} /><button className="secondary">Spara</button></form>}</> : <span className="muted">–</span>}</td></tr>)}
          {!o.rows.length && <tr><td colSpan={8} className="muted">Inga utländska inkomster registrerade för {year}.</td></tr>}</tbody></table>
      <form action={itemAction.bind(null, id, year)} className="row card">
        <label>Datum<input type="date" name="received_on" defaultValue={`${year}-${today().slice(5)}`} required /></label>
        <label>Land<input name="country" maxLength={2} required placeholder="US" style={{ maxWidth: '4rem' }} /></label>
        <label>Inkomst<select name="kind">{Object.entries(KIND_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <label>Utbetalare<input name="payer" maxLength={200} /></label>
        <label>Brutto (kr)<input name="gross" inputMode="decimal" required style={{ maxWidth: '7rem' }} /></label>
        <label>Källskatt (kr)<input name="withheld" inputMode="decimal" style={{ maxWidth: '7rem' }} /></label>
        <label>Avtalssats (%)<input name="treaty_pct" inputMode="decimal" style={{ maxWidth: '5rem' }} /></label>
        <div><button>Lägg till</button></div></form>
      <h2>Årets avräkning</h2>
      {o.carryover.length > 0 && <p className="small">Sparat från tidigare år: {o.carryover.map((c) => `${c.year}: ${kr(c.amount)} kr (senast ${c.lastYear})`).join(' · ')}</p>}
      {y && <div className="row">
        <div className="card stat"><div className="label">Avräknat</div><div className="value ft-credited">{kr(y.credited)}</div></div>
        <div className="card stat"><div className="label">Sparas till kommande år</div><div className="value ft-carried">{kr(y.carried)}</div></div>
      </div>}
      {o.laterSaved ? <p className="muted">Ett senare år är redan beräknat.</p> : <form action={computeAction.bind(null, id, year)} className="row card">
        <label>Överskott (skattemässigt resultat, kr)<input name="taxable_income" inputMode="decimal" defaultValue={y ? String(y.taxable_income / 100) : ''} required /></label>
        <label>Svensk skatt före avräkning (kr)<input name="swedish_tax" inputMode="decimal" defaultValue={y ? String(y.swedish_tax / 100) : ''} required /></label>
        <label>Utländska inkomster netto (kr)<input name="foreign_income" inputMode="decimal" placeholder={String(o.totals.gross / 100)} defaultValue={y ? String(y.foreign_income / 100) : ''} /></label>
        <div><button>Beräkna avräkning</button></div></form>}
    </div>
  );
}
