import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { overview } from '@/lib/services/fundraising';
import { lotteryAction, lotteryReportedAction, regAction, yearAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function Fundraising({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'ledger' });
  const o = await overview(company.id);
  const id = company.id;
  const pct = (v: number) => `${String(v).replace('.', ',')} %`;
  return (
    <div style={{ maxWidth: 1150 }}>
      <h1>Insamlingar och lotterier</h1>
      <Flash searchParams={searchParams} />
      <p className="small">Gåvor och lotteriintäkter i en allmännyttig ideell förening är momsfria. Med 90-konto ska minst 75 % av intäkterna gå till ändamålet och högst 25 % till insamlings- och administrationskostnader –
        överskrids gränsen tre år i följd återkallas kontot. Ett registreringslotteri hos kommunen gäller högst fem år och får omsätta högst 33 1/3 prisbasbelopp. Vinstvärdet ska vara 35–50 % av insatserna och en kontant vinst högst ett prisbasbelopp.
        Varje lotteri redovisas till kommunens kontrollant efter dragningen.</p>
      <h2>Insamling (90-konto)</h2>
      {o.streak > 0 && <p className={`small ${o.revokeRisk ? 'bad' : ''} fr-streak`}>Kostnaderna har överstigit 25 % <b>{o.streak}</b> år i följd{o.revokeRisk ? ' – 90-kontot kan återkallas' : ''}.</p>}
      <table className="small"><thead><tr><th>År</th><th className="num">Intäkter</th><th className="num">Till ändamålet</th><th className="num">Insamlingskostnader</th><th className="num">Administration</th><th className="num">Ändamål</th><th className="num">Kostnader</th></tr></thead>
        <tbody>{o.years.map((y) => <tr key={y.year} className="fr-year" data-year={y.year} data-ok={String(y.ok)}>
          <td>{y.year}</td><td className="num">{kr(y.total_income)}</td><td className="num">{kr(y.purpose_paid)}</td><td className="num">{kr(y.fundraising_costs)}</td><td className="num">{kr(y.admin_costs)}</td>
          <td className={`num ${y.purposePct >= 75 ? 'good' : 'bad'} fr-purpose`}>{pct(y.purposePct)}</td><td className={`num ${y.costPct <= 25 ? 'good' : 'bad'} fr-cost`}>{pct(y.costPct)}</td></tr>)}
          {!o.years.length && <tr><td colSpan={7} className="muted">Inga år registrerade.</td></tr>}</tbody></table>
      <form action={yearAction.bind(null, id)} className="card">
        <div className="row">
          <label>År<input name="year" inputMode="numeric" defaultValue={String(Number(today().slice(0, 4)) - 1)} style={{ maxWidth: '5rem' }} /></label>
          <label>Totala intäkter (kr)<input name="total_income" inputMode="decimal" required /></label>
          <label>Till ändamålet (kr)<input name="purpose_paid" inputMode="decimal" /></label>
          <label>Insamlingskostnader (kr)<input name="fundraising_costs" inputMode="decimal" /></label>
          <label>Administration (kr)<input name="admin_costs" inputMode="decimal" /></label>
          <label>90-konto<input name="account_90" maxLength={20} placeholder="90…" /></label>
        </div>
        <button>Spara år</button>
      </form>
      <h2>Lotterier</h2>
      <table className="small"><thead><tr><th>Kommun</th><th>Gäller</th><th>Kontrollant</th><th className="num">Insatser</th><th className="num">Gräns</th><th className="num">Använt</th></tr></thead>
        <tbody>{o.registrations.map((r) => <tr key={r.id} className="fr-reg" data-municipality={r.municipality}>
          <td>{r.municipality}{r.reference ? <div className="muted">{r.reference}</div> : null}</td><td>{r.valid_from} – {r.valid_to}</td><td>{r.controller}</td>
          <td className="num fr-used">{kr(r.used)}</td><td className="num">{kr(r.limit)}</td><td className={`num ${r.pct > 90 ? 'bad' : ''}`}>{pct(r.pct)}</td></tr>)}
          {!o.registrations.length && <tr><td colSpan={6} className="muted">Ingen registrering hos kommunen.</td></tr>}</tbody></table>
      <form action={regAction.bind(null, id)} className="row">
        <input name="municipality" placeholder="Kommun" maxLength={100} required aria-label="Kommun" />
        <input name="reference" placeholder="Diarienummer" maxLength={100} aria-label="Diarienummer" />
        <label className="small">Från<input type="date" name="valid_from" defaultValue={today()} required /></label>
        <label className="small">Till<input type="date" name="valid_to" required /></label>
        <input name="controller" placeholder="Kontrollant" maxLength={200} aria-label="Kontrollant" />
        <button className="secondary">Lägg till registrering</button>
      </form>
      {o.lotteries.length > 0 && <table className="small"><thead><tr><th>Lotteri</th><th>Dragning</th><th className="num">Insatser</th><th className="num">Vinster</th><th>Kontrollant</th></tr></thead>
        <tbody>{o.lotteries.map((l) => <tr key={l.id} className="fr-lottery" data-name={l.name}>
          <td>{l.name}{l.voucher_id ? <div><a href={`/c/${id}/verifikationer/${l.voucher_id}`}>verifikation</a></div> : null}</td><td>{l.drawn_on}</td><td className="num">{kr(l.stakes)}</td><td className="num">{kr(l.prize_value)}</td>
          <td>{l.reported_on ? <span className="good fr-reported">Redovisat {l.reported_on}</span> : l.pending ? <form action={lotteryReportedAction.bind(null, id, l.id)} className="row"><input type="date" name="reported_on" defaultValue={today()} aria-label="Redovisad" /><button className="secondary">Redovisat</button></form> : <span className="muted">Inte draget</span>}</td></tr>)}</tbody></table>}
      {o.registrations.length > 0 && <form action={lotteryAction.bind(null, id)} className="card">
        <div className="row">
          <label>Registrering<select name="registration_id">{o.registrations.map((r) => <option key={r.id} value={r.id}>{r.municipality} {r.valid_from}</option>)}</select></label>
          <label>Lotteri<input name="name" maxLength={200} required /></label>
          <label>Dragning<input type="date" name="drawn_on" defaultValue={today()} required /></label>
          <label>Sålda lotter (kr)<input name="stakes" inputMode="decimal" required /></label>
          <label>Vinstvärde (kr)<input name="prize_value" inputMode="decimal" required /></label>
          <label>Största kontanta vinst (kr)<input name="max_cash_prize" inputMode="decimal" /></label>
        </div>
        <div className="row">
          <label className="row small"><input type="checkbox" name="book" /> Bokför intäkten</label>
          <label>Bankkonto<input name="bank_account" inputMode="numeric" defaultValue="1930" style={{ maxWidth: '5rem' }} /></label>
        </div>
        <button>Registrera lotteri</button>
      </form>}
    </div>
  );
}
