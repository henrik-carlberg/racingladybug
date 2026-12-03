import { requireCompany } from '@/lib/server/auth';
import { Flash, type SP } from '@/components/ui';
import { kr, today } from '@/lib/format';
import { FEE_PCT, TAX_PCT } from '@/lib/athlete-pay';
import { overview } from '@/lib/services/athlete-pay';
import { athleteAction, feesAction, paymentAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function AthletePay({ params, searchParams }: { params: Promise<{ cid: string }>; searchParams: SP }) {
  const { cid } = await params;
  const { company } = await requireCompany(cid, { perm: 'payroll' });
  const sp = await searchParams;
  const year = typeof sp.year === 'string' && /^\d{4}$/.test(sp.year) ? Number(sp.year) : Number(today().slice(0, 4));
  const o = await overview(company.id, year);
  const id = company.id;
  return (
    <div style={{ maxWidth: 1150 }}>
      <h1>Ersättning till idrottsutövare</h1>
      <Flash searchParams={searchParams} />
      <p className="small">En ideell idrottsförening behöver inte göra skatteavdrag eller betala arbetsgivaravgifter för ersättning till en idrottsutövare så länge ersättningen under året är lägre än ett halvt prisbasbelopp
        ({kr(o.limit)} kr för {year}). Når ersättningen gränsen dras {TAX_PCT} % skatt och arbetsgivaravgifter ({FEE_PCT} %) betalas på hela årets ersättning. Resor och utrustning mot kvitto räknas inte in.
        All ersättning redovisas på individnivå i arbetsgivardeklarationen.</p>
      <form className="row small" method="get"><input name="year" defaultValue={year} inputMode="numeric" aria-label="År" style={{ maxWidth: '5rem' }} /><button className="secondary">Visa</button></form>
      <table className="small"><thead><tr><th>Idrottsutövare</th><th className="num">Ersättning {year}</th><th className="num">Kvar till gränsen</th><th className="num">Utlägg</th><th>Status</th></tr></thead>
        <tbody>{o.athletes.map((a) => <tr key={a.id} className="ip-row" data-name={a.name} data-over={a.over ? '1' : '0'}>
          <td>{a.name}{a.sport ? <div className="muted">{a.sport}</div> : null}</td><td className="num ip-fees">{kr(a.fees)}</td><td className="num ip-left">{a.over ? '–' : kr(a.left)}</td><td className="num">{kr(a.expenses)}</td>
          <td>{!a.over ? <span className="good">Under gränsen</span> : <>
            <span className="bad">Över gränsen</span> – avgifter {kr(a.employerFee)} kr{a.untaxed ? <div className="bad small ip-untaxed">Skatt saknas på {kr(a.untaxed)} kr utbetalt före gränsen</div> : null}
            {a.feeToBook > 0 ? <form action={feesAction.bind(null, id, a.id, year)} className="row"><input type="date" name="date" defaultValue={today()} aria-label="Datum" /><button className="secondary">Boka avgifter {kr(a.feeToBook)} kr</button></form>
              : <div className="good small ip-booked">Avgifterna är bokförda</div>}</>}</td></tr>)}
          {!o.athletes.length && <tr><td colSpan={5} className="muted">Inga idrottsutövare.</td></tr>}</tbody></table>
      <form action={athleteAction.bind(null, id)} className="row">
        <input name="name" placeholder="Namn" maxLength={200} required aria-label="Namn" />
        <input name="pnr" placeholder="Personnummer (12 siffror)" maxLength={13} aria-label="Personnummer" />
        <input name="sport" placeholder="Idrott" maxLength={100} aria-label="Idrott" />
        <button className="secondary">Lägg till idrottsutövare</button>
      </form>
      {o.athletes.length > 0 && <><h2>Ny utbetalning</h2>
        <form action={paymentAction.bind(null, id)} className="card row">
          <select name="athlete_id" aria-label="Idrottsutövare">{o.athletes.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select>
          <select name="kind" aria-label="Typ"><option value="fee">Ersättning</option><option value="travel">Resor mot kvitto</option><option value="equipment">Utrustning mot kvitto</option></select>
          <label className="small">Belopp (kr)<input name="amount" inputMode="decimal" required /></label>
          <label className="small">Utbetald<input type="date" name="paid_on" defaultValue={today()} required /></label>
          <label className="small">Avser<input name="note" maxLength={200} /></label>
          <label className="small">Bankkonto<input name="bank_account" defaultValue="1930" inputMode="numeric" style={{ maxWidth: '5rem' }} /></label>
          <button>Bokför utbetalning</button>
        </form></>}
      {o.payments.length > 0 && <><h2>Utbetalningar {year}</h2>
        <table className="small"><thead><tr><th>Datum</th><th>Idrottsutövare</th><th>Typ</th><th className="num">Belopp</th><th className="num">Skatteavdrag</th></tr></thead>
          <tbody>{o.payments.map((p) => <tr key={p.id} className="ip-payment" data-athlete={p.athlete}>
            <td>{p.voucher_id ? <a href={`/c/${id}/verifikationer/${p.voucher_id}`}>{p.paid_on}</a> : p.paid_on}</td><td>{p.athlete}</td><td>{p.label}{p.note ? <div className="muted">{p.note}</div> : null}</td>
            <td className="num">{kr(p.amount)}</td><td className="num ip-tax">{kr(p.tax)}</td></tr>)}</tbody></table></>}
    </div>
  );
}
